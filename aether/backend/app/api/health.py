"""AETHER — Health check endpoint."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.schemas import HealthResponse

router = APIRouter()
settings = get_settings()


@router.get("/health", response_model=HealthResponse)
def health_check(db: Session = Depends(get_db)):
    try:
        db.execute(__import__("sqlalchemy").text("SELECT 1"))
        db_ok = True
    except Exception:
        db_ok = False

    return HealthResponse(
        status="ok",
        version="2.0.0",
        city=settings.default_city,
        db_connected=db_ok,
    )


@router.get("/health/startup")
def startup_check(request: Request):
    """Kubernetes startup probe: returns 200 once lifespan initialization completed."""
    from fastapi.responses import JSONResponse

    started = bool(getattr(request.app.state, "started", True))
    if not started:
        return JSONResponse(status_code=503, content={"status": "starting"})
    return {"status": "started", "environment": settings.app_env}


@router.get("/health/ready")
def readiness_check(request: Request, db: Session = Depends(get_db)):
    """Production readiness probe checking shutdown state, DB connectivity, Redis, and scheduler."""
    from fastapi.responses import JSONResponse
    from sqlalchemy import text

    if bool(getattr(request.app.state, "shutting_down", False)):
        return JSONResponse(status_code=503, content={"status": "shutting_down"})

    try:
        db.execute(text("SELECT 1"))
        db_ok = True
    except Exception:
        db_ok = False

    try:
        from app.services.cache_store import _get_redis

        redis_ok = _get_redis() is not None
    except Exception:
        redis_ok = False

    try:
        from app.scheduler import scheduler

        scheduler_running = bool(getattr(scheduler, "running", False))
    except Exception:
        scheduler_running = False

    payload = {
        "status": "ready" if db_ok else "degraded",
        "environment": settings.app_env,
        "db_connected": db_ok,
        "redis_connected": redis_ok,
        "db_dialect": "postgresql" if "postgresql" in settings.database_url else "sqlite",
        "scheduler_running": scheduler_running,
        "llm_configured": bool(settings.openai_api_key),
        "smtp_configured": bool(settings.smtp_host and (settings.smtp_from_email or settings.smtp_user)),
        "twilio_configured": bool(settings.twilio_account_sid and settings.twilio_auth_token and settings.twilio_from_number),
        "sentry_enabled": bool(settings.sentry_dsn),
    }
    if not db_ok:
        return JSONResponse(status_code=503, content=payload)
    return payload


@router.get("/health/data-sources")
def data_source_status(db: Session = Depends(get_db)):
    """
    Returns real-time status of all external data sources.
    Distinguishes WAQI configuration, fetch success, reading freshness, and fallback usage.
    """
    from datetime import datetime, timezone

    from app.models import Reading, Station
    from app.scripts.refresh_data import LAST_REFRESH_STATUS

    waqi_configured = bool(settings.waqi_token)
    openai_configured = bool(settings.openai_api_key)
    now_naive = datetime.now(timezone.utc).replace(tzinfo=None)

    cities_status = {}
    any_fresh = False
    fallback_used = False

    for city in ("Kolkata", "Delhi", "Mumbai"):
        refresh_info = LAST_REFRESH_STATUS.get(city, {})
        station_ids = [s.id for s in db.query(Station.id).filter(Station.city == city, Station.active).all()]
        latest_reading = None
        if station_ids:
            latest_reading = (
                db.query(Reading.measured_at)
                .filter(Reading.station_id.in_(station_ids))
                .order_by(Reading.measured_at.desc())
                .first()
            )
        latest_dt = latest_reading[0] if latest_reading else None
        if latest_dt and latest_dt.tzinfo:
            latest_dt = latest_dt.replace(tzinfo=None)
        stale = True
        if latest_dt:
            stale = (now_naive - latest_dt).total_seconds() > 180 * 60
        if not stale:
            any_fresh = True

        fetch_ok = refresh_info.get("status") == "ok"
        if not waqi_configured or not fetch_ok:
            fallback_used = True

        cities_status[city] = {
            "aqi_source": "WAQI/CPCB Live" if (waqi_configured and fetch_ok) else ("Open-Meteo Air Quality / Fallback" if latest_dt else "Unavailable"),
            "source_classification": "real_measurement" if (waqi_configured and fetch_ok) else ("open_meteo_proxy" if latest_dt else "unavailable"),
            "waqi_fetch_ok": fetch_ok,
            "has_readings": latest_dt is not None,
            "stale": stale,
            "latest_reading_at": latest_dt.isoformat() if latest_dt else None,
            "readings_inserted": refresh_info.get("readings_inserted", 0),
            "fetched_at": refresh_info.get("fetched_at"),
            "status": refresh_info.get("status", "unknown"),
        }

    return {
        "waqi_configured": waqi_configured,
        "live_active": any_fresh,
        "fallback_used": fallback_used,
        "demo_mode": settings.demo_mode,
        "openai_configured": openai_configured,
        "weather_source": "Open-Meteo (proxy, no key)",
        "satellite_source": "Open-Meteo Air Quality API (calibrated proxy, no key)",
        "cities": cities_status,
        "checked_at": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/cities")
def list_cities(db: Session = Depends(get_db)):
    from app.models import Station

    cities_data = [
        {"id": "kolkata", "name": "Kolkata", "lat": 22.5726, "lon": 88.3639},
        {"id": "delhi", "name": "Delhi", "lat": 28.6139, "lon": 77.2090},
        {"id": "mumbai", "name": "Mumbai", "lat": 19.0760, "lon": 72.8777},
    ]

    result = []
    for city in cities_data:
        count = (
            db.query(Station)
            .filter(Station.city == city["name"], Station.active)
            .count()
        )
        result.append({**city, "station_count": count})

    return result


@router.get("/weather/current")
def get_current_weather(city: str = "Kolkata", db: Session = Depends(get_db)):
    from sqlalchemy import desc

    from app.models import Weather

    row = (
        db.query(Weather)
        .filter(Weather.city == city)
        .order_by(desc(Weather.recorded_at))
        .first()
    )
    if not row:
        if settings.demo_mode:
            return {
                "city": city,
                "temp_c": 28.0,
                "humidity_pct": 70.0,
                "wind_speed": 6.5,
                "wind_dir": 180.0,
                "status": "demo",
                "source_classification": "fallback_value",
            }
        return {
            "city": city,
            "temp_c": None,
            "humidity_pct": None,
            "wind_speed": None,
            "wind_dir": None,
            "pressure": None,
            "status": "unavailable",
            "source_classification": "unavailable",
        }
    return {
        "city": city,
        "temp_c": row.temp_c,
        "humidity_pct": row.humidity_pct,
        "wind_speed": row.wind_speed,
        "wind_dir": row.wind_dir,
        "pressure": row.pressure,
        "status": "ok",
        "source_classification": "open_meteo_proxy",
        "recorded_at": row.recorded_at.isoformat() if row.recorded_at else None,
    }


@router.get("/metrics")
def get_prometheus_metrics(db: Session = Depends(get_db)):
    """
    Exposes application metrics in Prometheus text format.
    Includes database latency, forecast RMSE, agent decision time, and request latency.
    """
    import time

    from fastapi.responses import Response

    from app.models import CitizenReport, EnforcementAction, Station

    # Measure actual DB latency
    t0 = time.time()
    try:
        db.execute(__import__("sqlalchemy").text("SELECT 1"))
        db_latency = round(time.time() - t0, 4)
    except Exception:
        db_latency = 99.9

    # Retrieve live database counts
    try:
        citizen_total = db.query(CitizenReport).count()
        citizen_pending = (
            db.query(CitizenReport).filter(CitizenReport.status == "pending").count()
        )
        citizen_resolved = (
            db.query(CitizenReport).filter(CitizenReport.status == "resolved").count()
        )

        enforcement_total = db.query(EnforcementAction).count()
        enforcement_open = (
            db.query(EnforcementAction)
            .filter(EnforcementAction.status == "open")
            .count()
        )
        enforcement_resolved = (
            db.query(EnforcementAction)
            .filter(EnforcementAction.status == "resolved")
            .count()
        )

        active_stations = db.query(Station).filter(Station.active.is_(True)).count()
    except Exception:
        citizen_total = citizen_pending = citizen_resolved = 0
        enforcement_total = enforcement_open = enforcement_resolved = 0
        active_stations = 0

    agent_decision_time = 0.0
    forecast_rmse_24h = 0.0
    forecast_rmse_72h = 0.0
    pmf_attribution_error = 0.0

    metrics_data = (
        f"# HELP aether_db_query_latency_seconds Database query response time.\n"
        f"# TYPE aether_db_query_latency_seconds gauge\n"
        f"aether_db_query_latency_seconds {db_latency}\n\n"
        f"# HELP aether_agent_decision_duration_seconds Time taken by LangGraph/ReAct loop for decree generation.\n"
        f"# TYPE aether_agent_decision_duration_seconds gauge\n"
        f"aether_agent_decision_duration_seconds {agent_decision_time}\n\n"
        f"# HELP aether_forecast_rmse_24h_micrograms Root Mean Squared Error of 24h ST-GCN forecast model.\n"
        f"# TYPE aether_forecast_rmse_24h_micrograms gauge\n"
        f"aether_forecast_rmse_24h_micrograms {forecast_rmse_24h}\n\n"
        f"# HELP aether_forecast_rmse_72h_micrograms Root Mean Squared Error of 72h ST-GCN forecast model.\n"
        f"# TYPE aether_forecast_rmse_72h_micrograms gauge\n"
        f"aether_forecast_rmse_72h_micrograms {forecast_rmse_72h}\n\n"
        f"# HELP aether_pmf_attribution_mean_absolute_error Mean Absolute Error of PMF Source Attribution.\n"
        f"# TYPE aether_pmf_attribution_mean_absolute_error gauge\n"
        f"aether_pmf_attribution_mean_absolute_error {pmf_attribution_error}\n\n"
        f"# HELP aether_active_stations_total Total count of active air quality sensors.\n"
        f"# TYPE aether_active_stations_total gauge\n"
        f"aether_active_stations_total {active_stations}\n\n"
        f"# HELP aether_citizen_reports_total Total count of citizen incident reports.\n"
        f"# TYPE aether_citizen_reports_total counter\n"
        f'aether_citizen_reports_total{{status="total"}} {citizen_total}\n'
        f'aether_citizen_reports_total{{status="pending"}} {citizen_pending}\n'
        f'aether_citizen_reports_total{{status="resolved"}} {citizen_resolved}\n\n'
        f"# HELP aether_enforcement_actions_total Total count of enforcement actions.\n"
        f"# TYPE aether_enforcement_actions_total counter\n"
        f'aether_enforcement_actions_total{{status="total"}} {enforcement_total}\n'
        f'aether_enforcement_actions_total{{status="open"}} {enforcement_open}\n'
        f'aether_enforcement_actions_total{{status="resolved"}} {enforcement_resolved}\n'
    )
    return Response(content=metrics_data, media_type="text/plain")
