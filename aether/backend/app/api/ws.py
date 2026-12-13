"""
AETHER — Live WebSocket Telemetry Route
Pushes real-time station AQI readings to connected clients.
"""

from __future__ import annotations

import asyncio
import logging
import os
from typing import Any, Optional

from fastapi import APIRouter, WebSocket, WebSocketDisconnect, status
from sqlalchemy import func

from app.api.aqi import aqi_to_category
from app.api.auth import _extract_token, decode_access_token
from app.config import get_settings
from app.database import SessionLocal
from app.models import Reading, Station

logger = logging.getLogger(__name__)
router = APIRouter()


def _is_ws_origin_allowed(websocket: WebSocket) -> bool:
    origin = (websocket.headers.get("origin") or "").strip()
    if not origin:
        return True
    settings = get_settings()
    allowed = {o.strip().rstrip("/") for o in (settings.allowed_origins or "").split(",") if o.strip()}
    host = (websocket.headers.get("host") or "").strip()
    if host:
        allowed.add(f"http://{host}")
        allowed.add(f"https://{host}")
    return origin.rstrip("/") in allowed


@router.websocket("/ws/live")
async def websocket_live_aqi(
    websocket: WebSocket,
    city: str = "Kolkata",
    token: Optional[str] = None,
):
    """
    WebSocket endpoint for real-time AQI telemetry updates.
    Authenticates Bearer token, aether_session cookie (with Origin check), or ?token= before accepting.
    """
    if not _is_ws_origin_allowed(websocket):
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    auth_header = websocket.headers.get("authorization", "")
    session_cookie = websocket.cookies.get("aether_session")
    raw_token = _extract_token(auth_header, session_cookie) or (token or "").strip()
    auth_bypass = os.environ.get("AETHER_AUTH_REQUIRED", "true").lower() == "false"
    if raw_token:
        try:
            decode_access_token(raw_token)
        except Exception:
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
            return
    elif not auth_bypass:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    await websocket.accept()
    subscribed_city = city
    disconnect_event = asyncio.Event()
    logger.info(f"🔌 WebSocket subscriber connected: city={subscribed_city}")

    async def read_incoming():
        nonlocal subscribed_city
        try:
            while True:
                data = await websocket.receive_json()
                if data.get("type") == "subscribe":
                    new_city = data.get("city")
                    if new_city:
                        subscribed_city = new_city
                        logger.info(
                            f"🔄 WebSocket subscription updated to: city={subscribed_city}"
                        )
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            disconnect_event.set()

    reader_task = asyncio.create_task(read_incoming())

    try:
        while not disconnect_event.is_set():
            db = SessionLocal()
            try:
                current_city = subscribed_city
                stations = (
                    db.query(Station)
                    .filter(Station.city == current_city, Station.active)
                    .all()
                )
                station_ids = [s.id for s in stations]
                station_map = {s.id: s for s in stations}

                points: list[dict[str, Any]] = []
                if station_ids:
                    # Query latest readings for active stations
                    latest_subq = (
                        db.query(
                            Reading.station_id,
                            func.max(Reading.measured_at).label("max_ts"),
                        )
                        .filter(Reading.station_id.in_(station_ids))
                        .group_by(Reading.station_id)
                        .subquery()
                    )

                    readings = (
                        db.query(Reading)
                        .join(
                            latest_subq,
                            (Reading.station_id == latest_subq.c.station_id)
                            & (Reading.measured_at == latest_subq.c.max_ts),
                        )
                        .all()
                    )

                    for r in readings:
                        if r.station_id in station_map:
                            s = station_map[r.station_id]
                            points.append(
                                {
                                    "station_id": s.id,
                                    "station_code": s.station_code,
                                    "name": s.name,
                                    "lat": s.lat,
                                    "lon": s.lon,
                                    "city": s.city,
                                    "aqi": r.aqi,
                                    "category": aqi_to_category(r.aqi)
                                    if r.aqi is not None
                                    else None,
                                    "pm25": r.pm25,
                                    "pm10": r.pm10,
                                    "measured_at": r.measured_at.isoformat()
                                    if r.measured_at
                                    else None,
                                }
                            )

                # Push telemetry package even when station_count == 0
                await websocket.send_json(
                    {
                        "type": "telemetry_update",
                        "city": current_city,
                        "station_count": len(points),
                        "readings": points,
                    }
                )

                if station_ids:

                    # Check for threshold spikes (AQI >= 300)
                    for p in points:
                        if p["aqi"] is not None and p["aqi"] >= 300:
                            await websocket.send_json(
                                {
                                    "type": "alert",
                                    "alert_type": "threshold_spike",
                                    "severity": "critical",
                                    "station_name": p["name"],
                                    "city": current_city,
                                    "aqi": p["aqi"],
                                    "message": f"🚨 CRITICAL ALERT: {p['name']} ({current_city}) AQI is severe ({p['aqi']}). Immediate abatement recommended.",
                                }
                            )

                    # Check for SLA breach targets (open enforcement actions in current city older than 2 hours)
                    from datetime import datetime, timedelta

                    from app.models import EnforcementAction

                    two_hours_ago = datetime.utcnow() - timedelta(hours=2)
                    overdue_actions = (
                        db.query(EnforcementAction)
                        .filter(
                            EnforcementAction.city == current_city,
                            EnforcementAction.status == "open",
                            EnforcementAction.created_at < two_hours_ago,
                        )
                        .all()
                    )

                    for action in overdue_actions:
                        await websocket.send_json(
                            {
                                "type": "alert",
                                "alert_type": "sla_breach",
                                "severity": "high",
                                "action_id": action.id,
                                "ward_id": action.ward_id,
                                "city": current_city,
                                "message": f"⏳ SLA BREACH: Enforcement action #{action.id} ('{action.action_text}') has been pending for over 2 hours without field deployment!",
                            }
                        )

            except WebSocketDisconnect:
                break
            except RuntimeError as e:
                err_msg = str(e).lower()
                if "close" in err_msg or "send" in err_msg or "disconnect" in err_msg:
                    break
                logger.warning(f"WebSocket runtime event: {e}")
                break
            except Exception as e:
                err_msg = str(e).lower()
                if "close" in err_msg or "cannot call" in err_msg or "send" in err_msg:
                    break
                logger.error(f"Error preparing telemetry package inside WebSocket: {e}")
            finally:
                db.close()

            # Sleep for 10 seconds before broadcasting next tick, waking immediately on disconnect
            try:
                await asyncio.wait_for(disconnect_event.wait(), timeout=10)
                break
            except asyncio.TimeoutError:
                pass

    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        reader_task.cancel()
        logger.info(f"🔌 WebSocket subscriber disconnected: city={subscribed_city}")
