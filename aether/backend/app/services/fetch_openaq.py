"""
AETHER — OpenAQ v3 Secondary Station Telemetry Fetcher
Provides independent CPCB/reference-grade station fallback when WAQI feeds
are delayed or unavailable for a city. Requires OPENAQ_API_KEY in env.
"""

from __future__ import annotations

import logging
import math
from datetime import datetime, timezone

import requests
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Reading, Station
from app.utils.aqi_utils import compute_indian_aqi

logger = logging.getLogger(__name__)

OPENAQ_V3_BASE = "https://api.openaq.org/v3"

CITY_CENTERS: dict[str, tuple[float, float]] = {
    "Kolkata": (22.5726, 88.3639),
    "Delhi": (28.6139, 77.2090),
    "Mumbai": (19.0760, 72.8777),
}


def _find_nearest_station(lat: float, lon: float, db_stations: list[Station]) -> Station | None:
    best = None
    best_dist = float("inf")
    for st in db_stations:
        if st.lat is not None and st.lon is not None:
            dist = math.sqrt((st.lat - lat) ** 2 + (st.lon - lon) ** 2)
            if dist < best_dist:
                best_dist = dist
                best = st
    return best if best_dist < 0.25 else None


def _normalize_openaq_value(param: str, val: float, units: str | None) -> float | None:
    """Normalize OpenAQ v3 sensor units to India CPCB NAQI units (ug/m3, mg/m3 for CO)."""
    if val < 0:
        return None
    u = (units or "").lower()
    if param == "co":
        if "ug" in u or "µg" in u:
            val = val / 1000.0
        elif "ppb" in u:
            val = (val * 1.145) / 1000.0
        elif "ppm" in u:
            val = val * 1.145
        elif val > 35.0:
            # OpenAQ India CPCB stations report CO in ug/m3 even when units metadata is omitted
            val = val / 1000.0
        return round(val, 3) if 0.0 <= val <= 100.0 else None
    if param in ("pm25", "pm10"):
        if "mg" in u:
            val = val * 1000.0
        max_bound = 1200.0 if param == "pm25" else 2000.0
        return round(val, 2) if 0.0 <= val <= max_bound else None
    if param in ("no2", "so2", "o3"):
        if "mg" in u:
            val = val * 1000.0
        return round(val, 2) if 0.0 <= val <= 2500.0 else None
    return val


def _extract_sensor_map(loc: dict) -> dict[int, tuple[str, str]]:
    """Map OpenAQ sensor ID -> (parameter_name, units)."""
    out: dict[int, tuple[str, str]] = {}
    for s in loc.get("sensors") or []:
        sid = s.get("id")
        param = s.get("parameter") or {}
        pname = param.get("name")
        units = param.get("units") or ""
        if sid and pname:
            out[int(sid)] = (str(pname), str(units))
    return out


def fetch_openaq_v3_point(lat: float, lon: float, radius_m: int = 8000) -> dict | None:
    """Fetch latest PM2.5 / PM10 near (lat, lon) from OpenAQ v3 when OPENAQ_API_KEY is set."""
    api_key = get_settings().openaq_api_key
    if not api_key:
        return None
    headers = {"X-API-Key": api_key}
    try:
        loc_resp = requests.get(
            f"{OPENAQ_V3_BASE}/locations",
            params={"coordinates": f"{lat:.4f},{lon:.4f}", "radius": radius_m, "limit": 5},
            headers=headers,
            timeout=6,
        )
        if loc_resp.status_code != 200:
            return None
        locations = loc_resp.json().get("results") or []
        for loc in locations:
            loc_id = loc.get("id")
            if not loc_id:
                continue
            sensors = _extract_sensor_map(loc)
            latest_resp = requests.get(
                f"{OPENAQ_V3_BASE}/locations/{loc_id}/latest",
                headers=headers,
                timeout=6,
            )
            if latest_resp.status_code != 200:
                continue
            vals: dict[str, float] = {}
            latest_ts: datetime | None = None
            for item in latest_resp.json().get("results") or []:
                s_info = sensors.get(item.get("sensorsId"))
                if not s_info:
                    continue
                param, units = s_info
                raw_val = item.get("value")
                if param in ("pm25", "pm10", "no2", "so2", "co", "o3") and isinstance(raw_val, (int, float)):
                    norm = _normalize_openaq_value(param, float(raw_val), units)
                    if norm is not None:
                        vals[param] = norm
                dt_str = (item.get("datetime") or {}).get("utc")
                if dt_str:
                    try:
                        parsed = datetime.fromisoformat(str(dt_str).replace("Z", "+00:00")).astimezone(timezone.utc).replace(tzinfo=None)
                        if latest_ts is None or parsed > latest_ts:
                            latest_ts = parsed
                    except Exception:
                        pass
            if "pm25" in vals or "pm10" in vals:
                coords = loc.get("coordinates") or {}
                return {
                    "location_id": loc_id,
                    "name": loc.get("name") or f"OpenAQ-{loc_id}",
                    "lat": coords.get("latitude", lat),
                    "lon": coords.get("longitude", lon),
                    "pm25": vals.get("pm25"),
                    "pm10": vals.get("pm10"),
                    "no2": vals.get("no2"),
                    "so2": vals.get("so2"),
                    "co": vals.get("co"),
                    "o3": vals.get("o3"),
                    "measured_at": latest_ts or datetime.now(timezone.utc).replace(tzinfo=None),
                    "source": "openaq_v3",
                }
    except Exception as e:
        logger.debug(f"OpenAQ v3 lookup failed at ({lat}, {lon}): {e}")
    return None


def _repair_corrupted_openaq_rows(city: str, db_stations: list[Station], db: Session) -> int:
    """Fix any previously stored openaq_v3 rows where CO in ug/m3 inflated AQI to 500."""
    station_ids = [s.id for s in db_stations]
    if not station_ids:
        return 0
    bad_rows = (
        db.query(Reading)
        .filter(
            Reading.station_id.in_(station_ids),
            Reading.source == "openaq_v3",
            Reading.co.isnot(None),
            Reading.co > 35.0,
        )
        .all()
    )
    fixed = 0
    for row in bad_rows:
        row.co = round(float(row.co) / 1000.0, 3)
        new_aqi, new_cat = compute_indian_aqi(
            pm25=row.pm25,
            pm10=row.pm10,
            no2=row.no2,
            so2=row.so2,
            co=row.co,
            o3=row.o3,
        )
        if new_aqi is not None:
            row.aqi = float(new_aqi)
            row.category = new_cat
            fixed += 1
    if fixed:
        db.commit()
        logger.info(f"Repaired {fixed} OpenAQ v3 CO-unit rows for {city}")
    return fixed


def fetch_and_store_openaq(city: str, db: Session) -> dict:
    """
    Query OpenAQ v3 locations for a city and store CPCB-calibrated readings
    on matching DB stations when OPENAQ_API_KEY is configured.
    """
    api_key = get_settings().openaq_api_key
    if not api_key:
        return {"status": "skipped", "city": city, "reason": "no_openaq_api_key", "readings_inserted": 0}

    center = CITY_CENTERS.get(city)
    if not center:
        return {"status": "error", "city": city, "reason": "unknown_city", "readings_inserted": 0}

    db_stations = db.query(Station).filter(Station.city == city, Station.active).all()
    if not db_stations:
        return {"status": "ok", "city": city, "readings_inserted": 0}

    _repair_corrupted_openaq_rows(city, db_stations, db)

    headers = {"X-API-Key": api_key}
    inserted = 0
    try:
        loc_resp = requests.get(
            f"{OPENAQ_V3_BASE}/locations",
            params={"coordinates": f"{center[0]:.4f},{center[1]:.4f}", "radius": 25000, "limit": 20},
            headers=headers,
            timeout=10,
        )
        loc_resp.raise_for_status()
        locations = loc_resp.json().get("results") or []

        for loc in locations:
            loc_id = loc.get("id")
            coords = loc.get("coordinates") or {}
            lat, lon = coords.get("latitude"), coords.get("longitude")
            if not loc_id or lat is None or lon is None:
                continue
            matched = _find_nearest_station(float(lat), float(lon), db_stations)
            if not matched:
                continue

            sensors = _extract_sensor_map(loc)
            latest_resp = requests.get(
                f"{OPENAQ_V3_BASE}/locations/{loc_id}/latest",
                headers=headers,
                timeout=8,
            )
            if latest_resp.status_code != 200:
                continue

            vals: dict[str, float] = {}
            measured_at: datetime | None = None
            for item in latest_resp.json().get("results") or []:
                s_info = sensors.get(item.get("sensorsId"))
                if not s_info:
                    continue
                param, units = s_info
                raw_val = item.get("value")
                if param in ("pm25", "pm10", "no2", "so2", "co", "o3") and isinstance(raw_val, (int, float)):
                    norm = _normalize_openaq_value(param, float(raw_val), units)
                    if norm is not None:
                        vals[param] = norm
                dt_str = (item.get("datetime") or {}).get("utc")
                if dt_str:
                    try:
                        parsed = datetime.fromisoformat(str(dt_str).replace("Z", "+00:00")).astimezone(timezone.utc).replace(tzinfo=None)
                        if measured_at is None or parsed > measured_at:
                            measured_at = parsed
                    except Exception:
                        pass

            if "pm25" not in vals and "pm10" not in vals:
                continue

            aqi_val, category = compute_indian_aqi(
                pm25=vals.get("pm25"),
                pm10=vals.get("pm10"),
                no2=vals.get("no2"),
                so2=vals.get("so2"),
                co=vals.get("co"),
                o3=vals.get("o3"),
            )
            if aqi_val is None:
                continue

            ts = measured_at or datetime.now(timezone.utc).replace(tzinfo=None)
            exists = (
                db.query(Reading.id)
                .filter(Reading.station_id == matched.id, Reading.measured_at == ts)
                .first()
            )
            if exists:
                continue

            age_mins = (datetime.now(timezone.utc).replace(tzinfo=None) - ts).total_seconds() / 60.0
            q_flag = "stale" if age_mins > 180 else ("delayed" if age_mins > 60 else "valid")
            db.add(
                Reading(
                    station_id=matched.id,
                    measured_at=ts,
                    pm25=vals.get("pm25"),
                    pm10=vals.get("pm10"),
                    no2=vals.get("no2"),
                    so2=vals.get("so2"),
                    co=vals.get("co"),
                    o3=vals.get("o3"),
                    aqi=float(aqi_val),
                    category=category,
                    source="openaq_v3",
                    quality_flag=q_flag,
                )
            )
            inserted += 1

        db.commit()
        return {"status": "ok", "city": city, "readings_inserted": inserted}
    except Exception as e:
        db.rollback()
        logger.warning(f"OpenAQ v3 refresh failed for {city}: {e}")
        return {"status": "error", "city": city, "reason": str(e), "readings_inserted": 0}
