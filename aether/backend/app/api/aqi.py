"""AETHER — AQI data endpoints."""

from __future__ import annotations

import math
import time
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Attribution, Reading, Station, Ward
from app.schemas import HeatmapPoint, LiveAQIPoint, WardDetail, WardOut
from app.services.attributor import get_current_aqi_for_ward
from app.utils.aqi_utils import AQI_CATEGORIES, aqi_to_category, idw_interpolate

router = APIRouter()

_AQI_CACHE: dict[tuple[str, str], tuple[float, Any]] = {}
_AQI_CACHE_TTL_SEC = 30.0


def clear_aqi_cache() -> None:
    _AQI_CACHE.clear()


def ensure_readings_exist(city: str, db: Session):
    """Ensure that at least one station in the city has Reading rows. If not, trigger synchronous live data fetch."""
    import logging

    log = logging.getLogger(__name__)
    stations = db.query(Station).filter(Station.city == city, Station.active).all()
    station_ids = [st.id for st in stations]
    if not station_ids:
        return

    has_readings = (
        db.query(Reading).filter(Reading.station_id.in_(station_ids)).first()
        is not None
    )
    if not has_readings:
        log.info(
            f"No readings found in DB for {city} stations. Fetching live data synchronously..."
        )
        try:
            from app.services.fetch_waqi import fetch_and_store_waqi

            waqi_res = fetch_and_store_waqi(city, db)
            if waqi_res and waqi_res.get("status") == "ok":
                log.info(f"Synchronous live WAQI data fetch for {city} complete.")
                return
            log.warning(f"WAQI unavailable for {city}: {waqi_res}")
        except Exception as e:
            log.error(f"Synchronous live fetch failed for {city}: {e}")


@router.get("/aqi/live")
def get_live_aqi(
    response: Response,
    city: str = Query("Kolkata"),
    db: Session = Depends(get_db),
):
    """Get latest AQI reading per station with short TTL cache and CDN Cache-Control."""
    response.headers["Cache-Control"] = "public, s-maxage=60, stale-while-revalidate=120"
    cache_key = ("live", city.lower())
    cached = _AQI_CACHE.get(cache_key)
    if cached and cached[0] > time.monotonic():
        return cached[1]
    ensure_readings_exist(city, db)
    # Subquery for latest reading per station
    latest_readings = (
        db.query(Reading.station_id, func.max(Reading.measured_at).label("latest_time"))
        .group_by(Reading.station_id)
        .subquery()
    )

    latest_data = (
        db.query(Reading)
        .join(
            latest_readings,
            (Reading.station_id == latest_readings.c.station_id)
            & (Reading.measured_at == latest_readings.c.latest_time),
        )
        .all()
    )

    reading_map = {r.station_id: r for r in latest_data}
    stations = db.query(Station).filter(Station.city == city, Station.active).all()

    from app.scripts.refresh_data import LAST_REFRESH_STATUS

    refresh_status = LAST_REFRESH_STATUS.get(city, {}).get("status", "unknown")
    now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
    result = []
    for st in stations:
        reading = reading_map.get(st.id)
        freshness_mins: Optional[int] = None
        is_delayed = False
        is_stale = False
        is_expired = False
        if reading and reading.measured_at:
            m_naive = (
                reading.measured_at.replace(tzinfo=None)
                if reading.measured_at.tzinfo
                else reading.measured_at
            )
            freshness_mins = max(0, int((now_naive - m_naive).total_seconds() // 60))
            is_delayed = freshness_mins > 60
            is_stale = freshness_mins > 120
            is_expired = freshness_mins > 360

        if not reading or reading.aqi is None or is_expired:
            src_type = "unavailable"
            qual = "expired" if is_expired else "unavailable"
            src_name = "unavailable"
        elif is_stale:
            src_type = "stale"
            qual = "stale"
            src_name = getattr(reading, "source", None) or "WAQI/CPCB"
        else:
            src_type = "measured"
            qual = "delayed" if is_delayed else "good"
            src_name = getattr(reading, "source", None) or "WAQI/CPCB"

        exposed_aqi = None if is_expired else (reading.aqi if reading else None)
        result.append(
            LiveAQIPoint(
                station_id=st.id,
                station_code=st.station_code,
                name=st.name,
                lat=st.lat,
                lon=st.lon,
                city=st.city,
                aqi=exposed_aqi,
                category=aqi_to_category(exposed_aqi),
                pm25=None if is_expired else (reading.pm25 if reading else None),
                pm10=None if is_expired else (reading.pm10 if reading else None),
                no2=None if is_expired else (reading.no2 if reading else None),
                measured_at=reading.measured_at if reading else None,
                source=src_name,
                source_type=src_type,
                quality=qual,
                freshness_minutes=freshness_mins,
                delayed=is_delayed,
                stale=is_stale,
                refresh_status=refresh_status,
            )
        )
    _AQI_CACHE[cache_key] = (time.monotonic() + _AQI_CACHE_TTL_SEC, result)
    return result


@router.get("/aqi/landing-summary")
def get_landing_summary(
    response: Response,
    db: Session = Depends(get_db),
):
    """Return one cached, provenance-rich summary for the public landing page."""
    response.headers["Cache-Control"] = "public, s-maxage=30, stale-while-revalidate=60"
    cache_key = ("landing-summary", "all-cities")
    cached = _AQI_CACHE.get(cache_key)
    if cached and cached[0] > time.monotonic():
        return cached[1]

    from app.models import Weather

    cities: dict[str, dict[str, Any]] = {}
    for city in ("Kolkata", "Delhi", "Mumbai"):
        ensure_readings_exist(city, db)

        stations = db.query(Station).filter(Station.city == city, Station.active).all()
        station_ids = [station.id for station in stations]
        latest_readings = []
        if station_ids:
            latest_times = (
                db.query(Reading.station_id, func.max(Reading.measured_at).label("latest_time"))
                .filter(Reading.station_id.in_(station_ids))
                .group_by(Reading.station_id)
                .subquery()
            )
            latest_readings = (
                db.query(Reading)
                .join(
                    latest_times,
                    (Reading.station_id == latest_times.c.station_id)
                    & (Reading.measured_at == latest_times.c.latest_time),
                )
                .all()
            )

        now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
        measured = []
        stale_count = 0
        latest_times = []
        for reading in latest_readings:
            if reading.aqi is None or not reading.measured_at:
                continue
            measured_at = reading.measured_at.replace(tzinfo=None) if reading.measured_at.tzinfo else reading.measured_at
            freshness_minutes = max(0, int((now_naive - measured_at).total_seconds() // 60))
            latest_times.append(reading.measured_at)
            if freshness_minutes <= 360:
                measured.append(reading)
            if freshness_minutes > 120:
                stale_count += 1

        avg_aqi = round(sum(r.aqi for r in measured if r.aqi is not None) / max(1, len(measured))) if measured else None

        pollutant_totals = {"PM2.5": 0.0, "PM10": 0.0, "NO2": 0.0}
        pollutant_counts = {"PM2.5": 0, "PM10": 0, "NO2": 0}
        for reading in measured:
            for key, value in (("PM2.5", reading.pm25), ("PM10", reading.pm10), ("NO2", reading.no2)):
                if value is not None:
                    pollutant_totals[key] += float(value)
                    pollutant_counts[key] += 1
        dominant_pollutant = None
        if pollutant_counts:
            available = [key for key in pollutant_counts if pollutant_counts[key] > 0]
            if available:
                dominant_pollutant = max(available, key=lambda key: pollutant_totals[key] / pollutant_counts[key])

        wards = db.query(Ward).filter(Ward.city == city).all()
        station_points = [
            (next((s.lat for s in stations if s.id == r.station_id), 0),
             next((s.lon for s in stations if s.id == r.station_id), 0),
             r.aqi)
            for r in measured
            if r.aqi is not None
        ]
        ward_values = []
        for ward in wards:
            interpolated = idw_interpolate(ward.lat, ward.lon, station_points, power=2.0)
            if interpolated is not None:
                ward_values.append({"ward_id": ward.id, "ward_no": ward.ward_no, "ward_name": ward.name, "lat": ward.lat, "lon": ward.lon, "aqi": round(interpolated)})

        peak_ward = max(ward_values, key=lambda ward: ward["aqi"]) if ward_values else None
        cleanest_ward = min(ward_values, key=lambda ward: ward["aqi"]) if ward_values else None

        weather = (
            db.query(Weather)
            .filter(Weather.city == city, Weather.is_forecast.is_(False))
            .order_by(Weather.recorded_at.desc())
            .first()
        )

        latest_timestamp = max(latest_times) if latest_times else None
        forecast_outlook = []
        cleanest_window = None
        try:
            from app.services.realtime_feeds import fetch_city_timeline

            for offset in (6, 12, 24):
                snapshot = fetch_city_timeline(city=city, offset_hours=offset, db=db)
                wards_snapshot = snapshot.get("wards", [])
                values = [float(point["aqi"]) for point in wards_snapshot if point.get("aqi") is not None]
                if values:
                    forecast_outlook.append({
                        "horizon_hours": offset,
                        "avg_aqi": round(sum(values) / len(values)),
                        "source": snapshot.get("source", "unavailable"),
                    })
            if forecast_outlook:
                cleanest = min(forecast_outlook, key=lambda point: point["avg_aqi"])
                cleanest_window = {
                    "horizon_hours": cleanest["horizon_hours"],
                    "avg_aqi": cleanest["avg_aqi"],
                    "source": cleanest["source"],
                }
        except Exception:
            forecast_outlook = []
            cleanest_window = None

        if avg_aqi is None:
            provenance = "unavailable"
        elif stale_count == len(measured) and measured:
            provenance = "stale"
        else:
            provenance = "measured"

        cities[city] = {
            "city": city,
            "avg_aqi": avg_aqi,
            "category": aqi_to_category(avg_aqi) if avg_aqi is not None else "Unavailable",
            "dominant_pollutant": dominant_pollutant,
            "active_station_count": len(stations),
            "measured_station_count": len(measured),
            "stale_station_count": stale_count,
            "peak_ward": peak_ward,
            "cleanest_ward": cleanest_ward,
            "search_wards": ward_values,
            "wind_speed": weather.wind_speed if weather else None,
            "wind_dir": weather.wind_dir if weather else None,
            "weather_source": "open_meteo_proxy" if weather else "unavailable",
            "measured_at": latest_timestamp.isoformat() if latest_timestamp else None,
            "provenance": provenance,
            "forecast_outlook": forecast_outlook,
            "cleanest_window": cleanest_window,
        }

    result = {"cities": cities, "generated_at": datetime.now(timezone.utc).isoformat()}
    _AQI_CACHE[cache_key] = (time.monotonic() + _AQI_CACHE_TTL_SEC, result)
    return result


@router.get("/aqi/heatmap")
def get_aqi_heatmap(
    response: Response,
    city: str = Query("Kolkata"),
    db: Session = Depends(get_db),
):
    """Get interpolated AQI for each ward center using batched readings and short TTL cache."""
    response.headers["Cache-Control"] = "public, s-maxage=60, stale-while-revalidate=120"
    cache_key = ("heatmap", city.lower())
    cached = _AQI_CACHE.get(cache_key)
    if cached and cached[0] > time.monotonic():
        return cached[1]
    ensure_readings_exist(city, db)
    latest_readings = (
        db.query(Reading.station_id, func.max(Reading.measured_at).label("latest_time"))
        .group_by(Reading.station_id)
        .subquery()
    )

    latest_data = (
        db.query(Reading)
        .join(
            latest_readings,
            (Reading.station_id == latest_readings.c.station_id)
            & (Reading.measured_at == latest_readings.c.latest_time),
        )
        .all()
    )

    from app.scripts.refresh_data import LAST_REFRESH_STATUS

    refresh_status = LAST_REFRESH_STATUS.get(city, {}).get("status", "unknown")
    station_map = {
        st.id: st for st in db.query(Station).filter(Station.city == city, Station.active).all()
    }
    now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
    valid_readings = [
        r
        for r in latest_data
        if r.station_id in station_map
        and r.aqi is not None
        and (
            not r.measured_at
            or (now_naive - (r.measured_at.replace(tzinfo=None) if r.measured_at.tzinfo else r.measured_at)).total_seconds()
            <= 360 * 60
        )
    ]
    station_points = [
        (station_map[r.station_id].lat, station_map[r.station_id].lon, r.aqi)
        for r in valid_readings
    ]
    latest_ts = max((r.measured_at for r in valid_readings if r.measured_at), default=None)
    all_stale = bool(valid_readings) and all(
        ((now_naive - (r.measured_at.replace(tzinfo=None) if r.measured_at.tzinfo else r.measured_at)).total_seconds() > 180 * 60)
        for r in valid_readings
        if r.measured_at
    )

    wards = db.query(Ward).filter(Ward.city == city).all()
    result = []
    for ward in wards:
        aqi = idw_interpolate(ward.lat, ward.lon, station_points, power=2.0)
        if aqi is None:
            hm_src_type = "unavailable"
            hm_qual = "unavailable"
            hm_src = "unavailable"
        elif all_stale:
            hm_src_type = "stale"
            hm_qual = "stale"
            hm_src = "IDW(power=2.0) from WAQI/CPCB"
        else:
            hm_src_type = "interpolated"
            hm_qual = "good"
            hm_src = "IDW(power=2.0) from WAQI/CPCB"
        result.append(
            HeatmapPoint(
                ward_id=ward.id,
                ward_no=ward.ward_no,
                ward_name=ward.name,
                lat=ward.lat,
                lon=ward.lon,
                aqi=aqi,
                category=aqi_to_category(aqi) if aqi is not None else "Unavailable",
                population=ward.population,
                svi_index=ward.svi_index,
                measured_at=latest_ts,
                source=hm_src,
                source_type=hm_src_type,
                quality=hm_qual,
                refresh_status=refresh_status,
            )
        )
    _AQI_CACHE[cache_key] = (time.monotonic() + _AQI_CACHE_TTL_SEC, result)
    return result


@router.get("/wards")
def get_wards(city: str = Query("Kolkata"), db: Session = Depends(get_db)):
    wards = db.query(Ward).filter(Ward.city == city).all()
    return [WardOut.model_validate(w) for w in wards]


@router.get("/wards/{ward_id}")
def get_ward_detail(ward_id: int, db: Session = Depends(get_db)):
    ward = db.query(Ward).filter(Ward.id == ward_id).first()
    if not ward:
        raise HTTPException(status_code=404, detail="Ward not found")

    aqi = get_current_aqi_for_ward(ward, db)
    attr = (
        db.query(Attribution)
        .filter(Attribution.ward_id == ward_id)
        .order_by(Attribution.computed_at.desc())
        .first()
    )

    attribution_data = None
    if attr:
        attribution_data = {
            "traffic": attr.traffic_pct,
            "industrial": attr.industrial_pct,
            "construction": attr.construction_pct,
            "biomass": attr.biomass_pct,
            "residential": attr.residential_pct,
        }

    from app.scripts.refresh_data import LAST_REFRESH_STATUS

    refresh_status = LAST_REFRESH_STATUS.get(ward.city, {}).get("status", "unknown")
    return WardDetail(
        id=ward.id,
        ward_no=ward.ward_no,
        name=ward.name,
        city=ward.city,
        lat=ward.lat,
        lon=ward.lon,
        population=ward.population,
        school_count=ward.school_count,
        hospital_count=ward.hospital_count,
        elderly_percentage=ward.elderly_percentage,
        child_percentage=ward.child_percentage,
        low_income_percentage=ward.low_income_percentage,
        svi_index=ward.svi_index,
        aqi=aqi,
        category=aqi_to_category(aqi),
        source="IDW(power=2.0) from WAQI/CPCB" if aqi is not None else "unavailable",
        source_type="interpolated" if aqi is not None else "unavailable",
        quality="good" if aqi is not None else "unavailable",
        refresh_status=refresh_status,
        primary_source=attr.primary_source if attr else None,
        attribution=attribution_data,
        geojson=ward.geojson,
    )


@router.get("/aqi/satellite")
def get_satellite_grid(city: str = Query("Kolkata"), db: Session = Depends(get_db)):
    """
    Get a calibrated Sentinel-5P tropospheric column density grid for the city bounds.
    """
    import time as _time

    cache_key = f"satellite_calibrated_{city}"
    cached = _SATELLITE_CACHE.get(cache_key)
    if cached and (_time.time() - cached["ts"]) < 3600:
        return cached["data"]

    from app.services.satellite import fetch_calibrated_satellite_grid

    result = fetch_calibrated_satellite_grid(city)
    _SATELLITE_CACHE[cache_key] = {"ts": _time.time(), "data": result}
    return result


# Module-level satellite data cache {city: {ts: float, data: dict}}
_SATELLITE_CACHE: dict = {}


@router.get("/aqi/timeline")
def get_aqi_timeline(
    city: str = Query("Kolkata"),
    offset_hours: int = Query(0, ge=-24, le=72),
    db: Session = Depends(get_db),
):
    """Get ward-level AQI snapshot at a historical (-24h..-1h) or forecast (+1h..+72h) offset."""
    from app.services.realtime_feeds import fetch_city_timeline

    return fetch_city_timeline(city=city, offset_hours=offset_hours, db=db)


@router.get("/aqi/firms-hotspots")
def get_firms_hotspots(city: str = Query("Kolkata")):
    """Get active thermal anomalies / fire hotspots for a city from NASA FIRMS / EONET."""
    from app.services.realtime_feeds import fetch_firms_hotspots

    return fetch_firms_hotspots(city=city)


@router.get("/aqi/clean-route")
def get_clean_air_route(
    city: str = Query("Kolkata"),
    origin_lat: float = Query(...),
    origin_lon: float = Query(...),
    dest_lat: float = Query(...),
    dest_lon: float = Query(...),
    db: Session = Depends(get_db),
):
    """Compute OSRM driving route alternatives scored against live ward AQI."""
    from app.services.realtime_feeds import compute_clean_air_route

    return compute_clean_air_route(
        city=city,
        origin_lat=origin_lat,
        origin_lon=origin_lon,
        dest_lat=dest_lat,
        dest_lon=dest_lon,
        db=db,
    )


@router.post("/stations/{station_id}/calibrate")
def calibrate_station(
    station_id: int,
    db: Session = Depends(get_db),
    _user: dict = Depends(__import__("app.api.auth", fromlist=["require_role"]).require_role("technician", "field_officer", "ward_official", "commissioner", "admin")),
):
    """Record station calibration timestamp (officials only)."""
    st = db.query(Station).filter(Station.id == station_id).first()
    if not st:
        raise HTTPException(status_code=404, detail="Station not found")
    st.last_calibrated_at = datetime.now(timezone.utc).replace(tzinfo=None)
    db.commit()
    clear_aqi_cache()
    return {"id": st.id, "station_code": st.station_code, "last_calibrated_at": st.last_calibrated_at.isoformat()}


@router.post("/stations/{station_id}/deactivate")
def deactivate_station(
    station_id: int,
    db: Session = Depends(get_db),
    _user: dict = Depends(__import__("app.api.auth", fromlist=["require_role"]).require_role("technician", "field_officer", "ward_official", "commissioner", "admin")),
):
    """Deactivate a malfunctioning or offline monitoring station (officials only)."""
    st = db.query(Station).filter(Station.id == station_id).first()
    if not st:
        raise HTTPException(status_code=404, detail="Station not found")
    st.active = False
    db.commit()
    clear_aqi_cache()
    return {"id": st.id, "station_code": st.station_code, "active": st.active}


@router.post("/stations/{station_id}/activate")
def activate_station(
    station_id: int,
    db: Session = Depends(get_db),
    _user: dict = Depends(__import__("app.api.auth", fromlist=["require_role"]).require_role("technician", "field_officer", "ward_official", "commissioner", "admin")),
):
    """Re-activate a monitoring station (officials only)."""
    st = db.query(Station).filter(Station.id == station_id).first()
    if not st:
        raise HTTPException(status_code=404, detail="Station not found")
    st.active = True
    db.commit()
    clear_aqi_cache()
    return {"id": st.id, "station_code": st.station_code, "active": st.active}


@router.get("/admin/ingestion/status")
def get_ingestion_status(
    limit: int = Query(25, ge=1, le=100),
    db: Session = Depends(get_db),
    _user: dict = Depends(__import__("app.api.auth", fromlist=["require_role"]).require_role("commissioner", "field_officer")),
):
    """Return durable ingestion job queue status, dead-letter count, and raw payload errors."""
    from app.models import IngestionJob, IngestionRawPayload

    jobs = db.query(IngestionJob).order_by(IngestionJob.id.desc()).limit(limit).all()
    dead_letter_count = db.query(IngestionJob).filter(IngestionJob.status == "dead_letter").count()
    retrying_count = db.query(IngestionJob).filter(IngestionJob.status == "retrying").count()
    recent_errors = (
        db.query(IngestionRawPayload)
        .filter(IngestionRawPayload.status == "error")
        .order_by(IngestionRawPayload.id.desc())
        .limit(10)
        .all()
    )
    return {
        "dead_letter_count": dead_letter_count,
        "retrying_count": retrying_count,
        "jobs": [
            {
                "id": j.id,
                "city": j.city,
                "source": j.source,
                "status": j.status,
                "attempts": j.attempts,
                "max_attempts": j.max_attempts,
                "records_inserted": j.records_inserted,
                "last_error": j.last_error,
                "fetched_at": j.fetched_at.isoformat() if j.fetched_at else None,
                "completed_at": j.completed_at.isoformat() if j.completed_at else None,
                "next_retry_at": j.next_retry_at.isoformat() if j.next_retry_at else None,
            }
            for j in jobs
        ],
        "recent_errors": [
            {
                "id": e.id,
                "job_id": e.job_id,
                "city": e.city,
                "source": e.source,
                "error_message": e.error_message,
                "fetched_at": e.fetched_at.isoformat() if e.fetched_at else None,
            }
            for e in recent_errors
        ],
    }


@router.post("/admin/ingestion/retry/{job_id}")
def retry_ingestion_job(
    job_id: int,
    db: Session = Depends(get_db),
    _user: dict = Depends(__import__("app.api.auth", fromlist=["require_role"]).require_role("commissioner", "field_officer")),
):
    """Manually retry a retrying or dead_letter ingestion job (officials only)."""
    from app.models import IngestionJob
    from app.services.ingestion_queue import run_ingestion_job

    job = db.query(IngestionJob).filter(IngestionJob.id == job_id).first()
    if not job:
        raise HTTPException(status_code=404, detail="Ingestion job not found")
    if job.status == "dead_letter":
        job.attempts = 0
        job.status = "pending"
        db.commit()
    updated = run_ingestion_job(db, job)
    clear_aqi_cache()
    return {
        "id": updated.id,
        "city": updated.city,
        "source": updated.source,
        "status": updated.status,
        "attempts": updated.attempts,
        "records_inserted": updated.records_inserted,
        "last_error": updated.last_error,
    }
