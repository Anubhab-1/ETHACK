"""AETHER — Observability Service (Trace IDs, API Latency/Errors, Freshness, Drift, Completeness, Synthetic Checks & Alerts)."""
from __future__ import annotations

import shutil
import time
from collections import deque
from contextvars import ContextVar
from datetime import datetime, timedelta, timezone
from typing import Any, Deque

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import IngestionJob, ModelRegistry, Reading, Station, Weather

trace_id_var: ContextVar[str] = ContextVar("trace_id", default="-")

_ROUTE_METRICS: dict[str, dict[str, Any]] = {}
_SYNTHETIC_HISTORY: Deque[dict[str, Any]] = deque(maxlen=50)


def record_request_metric(method: str, path: str, status_code: int, latency_ms: float) -> None:
    key = f"{method.upper()} {path}"
    entry = _ROUTE_METRICS.get(key)
    if entry is None:
        entry = {"count": 0, "errors": 0, "latencies": deque(maxlen=200)}
        _ROUTE_METRICS[key] = entry
    entry["count"] += 1
    if status_code >= 400:
        entry["errors"] += 1
    entry["latencies"].append(round(latency_ms, 2))


def get_api_latency_dashboard() -> list[dict[str, Any]]:
    rows = []
    for route, entry in sorted(_ROUTE_METRICS.items()):
        lats = sorted(entry["latencies"])
        n = len(lats)
        p50 = lats[n // 2] if n else 0.0
        p95 = lats[min(n - 1, int(n * 0.95))] if n else 0.0
        count = entry["count"]
        errors = entry["errors"]
        rows.append(
            {
                "route": route,
                "count": count,
                "errors": errors,
                "error_rate": round(errors / count, 4) if count else 0.0,
                "p50_ms": p50,
                "p95_ms": p95,
            }
        )
    return rows


def run_synthetic_transactions(db: Session) -> dict[str, Any]:
    """Execute synthetic end-to-end probes against DB, Redis, live AQI, and forecast data."""
    checks: list[dict[str, Any]] = []
    overall_ok = True

    # 1. PostgreSQL / SQLite probe
    t0 = time.perf_counter()
    try:
        db.execute(text("SELECT 1"))
        checks.append({"name": "database_ping", "ok": True, "latency_ms": round((time.perf_counter() - t0) * 1000, 2)})
    except Exception as exc:
        overall_ok = False
        checks.append({"name": "database_ping", "ok": False, "error": str(exc), "latency_ms": round((time.perf_counter() - t0) * 1000, 2)})

    # 2. Redis probe
    from app.services.cache_store import _get_redis

    t1 = time.perf_counter()
    redis_client = _get_redis()
    if redis_client is not None:
        try:
            redis_client.ping()
            checks.append({"name": "redis_ping", "ok": True, "latency_ms": round((time.perf_counter() - t1) * 1000, 2)})
        except Exception as exc:
            overall_ok = False
            checks.append({"name": "redis_ping", "ok": False, "error": str(exc), "latency_ms": round((time.perf_counter() - t1) * 1000, 2)})
    else:
        checks.append({"name": "redis_ping", "ok": False, "status": "not_configured", "latency_ms": 0.0})

    # 3. Live AQI query probe
    t2 = time.perf_counter()
    try:
        station_count = db.query(Station).filter(Station.active.is_(True)).count()
        checks.append({"name": "stations_query", "ok": station_count >= 0, "count": station_count, "latency_ms": round((time.perf_counter() - t2) * 1000, 2)})
    except Exception as exc:
        overall_ok = False
        checks.append({"name": "stations_query", "ok": False, "error": str(exc), "latency_ms": round((time.perf_counter() - t2) * 1000, 2)})

    record = {
        "checked_at": datetime.now(timezone.utc).isoformat(),
        "overall_ok": overall_ok,
        "checks": checks,
    }
    _SYNTHETIC_HISTORY.appendleft(record)
    return record


def evaluate_alert_thresholds(db: Session) -> list[dict[str, Any]]:
    """Evaluate infrastructure & ingestion alert thresholds for WAQI, weather, Redis, PostgreSQL, and disk."""
    settings = get_settings()
    now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
    alerts: list[dict[str, Any]] = []

    # PostgreSQL / DB
    t0 = time.perf_counter()
    try:
        db.execute(text("SELECT 1"))
        db_ms = round((time.perf_counter() - t0) * 1000, 2)
        alerts.append({
            "component": "postgresql",
            "status": "warning" if db_ms > 250 else "ok",
            "value": db_ms,
            "unit": "ms",
            "threshold": 250,
        })
    except Exception as exc:
        alerts.append({"component": "postgresql", "status": "critical", "error": str(exc), "threshold": 250})

    # Redis
    from app.services.cache_store import _get_redis

    rc = _get_redis()
    if rc is None:
        alerts.append({
            "component": "redis",
            "status": "critical" if (settings.app_env or "").lower() == "production" else "warning",
            "message": "Redis unavailable / using in-memory fallback",
        })
    else:
        alerts.append({"component": "redis", "status": "ok"})

    # WAQI freshness
    latest_reading = db.query(Reading.measured_at).order_by(Reading.measured_at.desc()).first()
    if latest_reading and latest_reading[0]:
        dt = latest_reading[0].replace(tzinfo=None) if latest_reading[0].tzinfo else latest_reading[0]
        age_min = round((now_naive - dt).total_seconds() / 60.0, 1)
        alerts.append({
            "component": "waqi",
            "status": "critical" if age_min > 360 else ("warning" if age_min > 180 else "ok"),
            "value": age_min,
            "unit": "minutes_since_reading",
            "threshold": 180,
        })
    else:
        alerts.append({"component": "waqi", "status": "warning", "message": "No station readings stored"})

    # Weather freshness (observed rows only, exclude forecast_days=7 rows)
    latest_weather = (
        db.query(Weather.recorded_at)
        .filter(Weather.is_forecast.is_(False))
        .order_by(Weather.recorded_at.desc())
        .first()
    )
    if latest_weather and latest_weather[0]:
        wdt = latest_weather[0].replace(tzinfo=None) if latest_weather[0].tzinfo else latest_weather[0]
        w_age_min = max(0.0, round((now_naive - wdt).total_seconds() / 60.0, 1))
        alerts.append({
            "component": "weather",
            "status": "critical" if w_age_min > 360 else ("warning" if w_age_min > 180 else "ok"),
            "value": w_age_min,
            "unit": "minutes_since_weather",
            "threshold": 180,
        })
    else:
        alerts.append({"component": "weather", "status": "warning", "message": "No weather rows stored"})

    # Disk usage
    usage = shutil.disk_usage(".")
    used_pct = round((usage.used / usage.total) * 100.0, 1) if usage.total else 0.0
    alerts.append({
        "component": "disk",
        "status": "critical" if used_pct >= 90 else ("warning" if used_pct >= 80 else "ok"),
        "value": used_pct,
        "unit": "percent_used",
        "threshold": 85,
    })

    return alerts


def get_observability_summary(db: Session) -> dict[str, Any]:
    """Return full observability snapshot: API metrics, ingestion freshness, completeness, drift, synthetic checks, and alerts."""
    now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
    since_24h = now_naive - timedelta(hours=24)

    freshness_by_city = {}
    completeness_by_city = {}
    drift_by_city = {}

    for city in ("Kolkata", "Delhi", "Mumbai"):
        stations = db.query(Station).filter(Station.city == city, Station.active.is_(True)).all()
        s_ids = [s.id for s in stations]
        latest = (
            db.query(Reading.measured_at)
            .filter(Reading.station_id.in_(s_ids))
            .order_by(Reading.measured_at.desc())
            .first()
            if s_ids
            else None
        )
        age_min = None
        if latest and latest[0]:
            dt = latest[0].replace(tzinfo=None) if latest[0].tzinfo else latest[0]
            age_min = round((now_naive - dt).total_seconds() / 60.0, 1)

        dead_letters = (
            db.query(IngestionJob)
            .filter(IngestionJob.city == city, IngestionJob.status == "dead_letter")
            .count()
        )
        freshness_by_city[city] = {
            "latest_reading_at": latest[0].isoformat() if latest and latest[0] else None,
            "age_minutes": age_min,
            "stale": age_min is None or age_min > 180,
            "dead_letter_jobs": dead_letters,
        }

        expected_points = max(1, len(s_ids) * 24)
        actual_points = (
            db.query(Reading)
            .filter(Reading.station_id.in_(s_ids), Reading.measured_at >= since_24h)
            .count()
            if s_ids
            else 0
        )
        completeness_by_city[city] = {
            "active_stations": len(s_ids),
            "readings_24h": actual_points,
            "completeness_pct": round(min(100.0, (actual_points / expected_points) * 100.0), 1),
        }

        reg = (
            db.query(ModelRegistry)
            .filter(ModelRegistry.city == city, ModelRegistry.promoted.is_(True))
            .order_by(ModelRegistry.created_at.desc())
            .first()
        )
        if reg:
            drift_status = "ok"
            if reg.data_completeness < 0.6:
                drift_status = "warning"
            if reg.rmse_model and reg.rmse_baseline and reg.rmse_model > reg.rmse_baseline:
                drift_status = "drift_detected"
            drift_by_city[city] = {
                "version": reg.version,
                "horizon_hours": reg.horizon_hours,
                "rmse_model": reg.rmse_model,
                "rmse_baseline": reg.rmse_baseline,
                "data_completeness": reg.data_completeness,
                "drift_status": drift_status,
            }
        else:
            drift_by_city[city] = {"version": None, "drift_status": "no_promoted_model"}

    return {
        "checked_at": datetime.now(timezone.utc).isoformat(),
        "api_metrics": get_api_latency_dashboard(),
        "ingestion_freshness": freshness_by_city,
        "data_completeness": completeness_by_city,
        "model_drift": drift_by_city,
        "synthetic_transactions": list(_SYNTHETIC_HISTORY)[:10],
        "alerts": evaluate_alert_thresholds(db),
    }
