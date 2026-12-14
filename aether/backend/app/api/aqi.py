"""AETHER — AQI data endpoints."""

from __future__ import annotations

import time
from datetime import datetime, timezone
from typing import Any, Literal, Optional, cast

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Attribution, Reading, Station, Ward
from app.schemas import HeatmapPoint, LiveAQIPoint, WardDetail, WardOut
from app.services.attributor import get_current_aqi_for_ward
from app.utils.aqi_utils import aqi_to_category, compute_indian_aqi, compute_sub_index, idw_interpolate

router = APIRouter()

_AQI_CACHE: dict[tuple[str, str], tuple[float, Any]] = {}
_AQI_CACHE_TTL_SEC = 30.0
_ANYWHERE_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_ANYWHERE_CACHE_TTL_SEC = 300.0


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


_REAL_WAQI_SOURCES = {"waqi", "waqi+open_meteo_aq"}


def _latest_readings_by_station(db: Session, station_ids: list[int]) -> dict[int, Reading]:
    """
    Return the best latest reading per station.
    Prefers a non-expired real WAQI reading (<= 360 min) over an open_meteo_aq fallback row
    so a fallback timestamp a few minutes newer cannot shadow a real hourly CPCB/WAQI reading.
    """
    if not station_ids:
        return {}
    rows = (
        db.query(Reading)
        .filter(Reading.station_id.in_(station_ids))
        .order_by(Reading.measured_at.desc(), Reading.id.desc())
        .all()
    )
    now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
    newest_any: dict[int, Reading] = {}
    newest_fresh_waqi: dict[int, Reading] = {}
    for row in rows:
        sid = row.station_id
        if sid not in newest_any:
            newest_any[sid] = row
        if sid not in newest_fresh_waqi and row.source in _REAL_WAQI_SOURCES and row.measured_at:
            m_naive = row.measured_at.replace(tzinfo=None) if row.measured_at.tzinfo else row.measured_at
            if (now_naive - m_naive).total_seconds() <= 360 * 60:
                newest_fresh_waqi[sid] = row
    return {sid: newest_fresh_waqi.get(sid, newest_any[sid]) for sid in newest_any}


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
    stations = db.query(Station).filter(Station.city == city, Station.active).all()
    reading_map = _latest_readings_by_station(db, [st.id for st in stations])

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
                source_type=cast(
                    Literal["measured", "modelled", "interpolated", "stale", "unavailable"],
                    src_type,
                ),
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
        latest_readings = list(_latest_readings_by_station(db, station_ids).values())

        now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
        measured = []
        stale_count = 0
        reading_timestamps: list[datetime] = []
        for reading in latest_readings:
            if reading.aqi is None or not reading.measured_at:
                continue
            measured_at = reading.measured_at.replace(tzinfo=None) if reading.measured_at.tzinfo else reading.measured_at
            freshness_minutes = max(0, int((now_naive - measured_at).total_seconds() // 60))
            reading_timestamps.append(reading.measured_at)
            if freshness_minutes <= 360:
                measured.append(reading)
            if freshness_minutes > 120:
                stale_count += 1

        avg_aqi = round(sum(r.aqi for r in measured if r.aqi is not None) / max(1, len(measured))) if measured else None

        pollutant_totals = {"PM2.5": 0.0, "PM10": 0.0, "NO2": 0.0, "O3": 0.0, "SO2": 0.0}
        pollutant_counts = {"PM2.5": 0, "PM10": 0, "NO2": 0, "O3": 0, "SO2": 0}
        for reading in measured:
            for key, value in (
                ("PM2.5", reading.pm25),
                ("PM10", reading.pm10),
                ("NO2", reading.no2),
                ("O3", reading.o3),
                ("SO2", reading.so2),
            ):
                if value is not None:
                    pollutant_totals[key] += float(value)
                    pollutant_counts[key] += 1

        sub_indices: dict[str, float] = {}
        avg_map = {
            key: (pollutant_totals[key] / pollutant_counts[key])
            for key in pollutant_counts
            if pollutant_counts[key] > 0
        }
        used_open_meteo_proxy = False
        if not avg_map:
            from app.services.fetch_waqi import fetch_city_open_meteo_pollutants

            om_aq = fetch_city_open_meteo_pollutants(city)
            if om_aq:
                for label, k in (("PM2.5", "pm25"), ("PM10", "pm10"), ("NO2", "no2"), ("O3", "o3"), ("SO2", "so2")):
                    if om_aq.get(k) is not None:
                        avg_map[label] = float(om_aq[k])  # type: ignore[arg-type]
                if avg_aqi is None:
                    om_aqi, _ = compute_indian_aqi(
                        pm25=om_aq.get("pm25"),
                        pm10=om_aq.get("pm10"),
                        no2=om_aq.get("no2"),
                        so2=om_aq.get("so2"),
                        co=om_aq.get("co"),
                        o3=om_aq.get("o3"),
                    )
                    if om_aqi is not None:
                        avg_aqi = round(om_aqi)
                        used_open_meteo_proxy = True

        for label, kw in (("PM2.5", "pm25"), ("PM10", "pm10"), ("NO2", "no2"), ("O3", "o3"), ("SO2", "so2")):
            if label in avg_map:
                idx = compute_sub_index(avg_map[label], kw)
                if idx is not None:
                    sub_indices[label] = float(idx)

        dominant_pollutant = max(sub_indices, key=lambda k: sub_indices[k]) if sub_indices else (
            max(avg_map, key=lambda k: avg_map[k]) if avg_map else None
        )

        wards = db.query(Ward).filter(Ward.city == city).all()
        station_points = [
            (next((s.lat for s in stations if s.id == r.station_id), 0),
             next((s.lon for s in stations if s.id == r.station_id), 0),
             r.aqi)
            for r in measured
            if r.aqi is not None
        ]
        ward_values: list[dict[str, Any]] = []
        for ward in wards:
            interpolated = idw_interpolate(ward.lat, ward.lon, station_points, power=2.0)
            if interpolated is not None:
                ward_values.append({"ward_id": ward.id, "ward_no": ward.ward_no, "ward_name": ward.name, "lat": ward.lat, "lon": ward.lon, "aqi": round(interpolated)})

        peak_ward = max(ward_values, key=lambda ward: float(ward["aqi"])) if ward_values else None
        cleanest_ward = min(ward_values, key=lambda ward: float(ward["aqi"])) if ward_values else None

        weather = (
            db.query(Weather)
            .filter(Weather.city == city, Weather.is_forecast.is_(False))
            .order_by(Weather.recorded_at.desc())
            .first()
        )

        latest_timestamp = max(reading_timestamps) if reading_timestamps else None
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
        elif used_open_meteo_proxy:
            provenance = "open_meteo_proxy"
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
    station_map = {
        st.id: st for st in db.query(Station).filter(Station.city == city, Station.active).all()
    }
    latest_data = list(_latest_readings_by_station(db, list(station_map.keys())).values())

    from app.scripts.refresh_data import LAST_REFRESH_STATUS

    refresh_status = LAST_REFRESH_STATUS.get(city, {}).get("status", "unknown")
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
                source_type=cast(
                    Literal["measured", "modelled", "interpolated", "stale", "unavailable"],
                    hm_src_type,
                ),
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


@router.get("/aqi/anywhere")
def get_anywhere_aqi(
    q: Optional[str] = Query(None, min_length=1, max_length=120),
    lat: Optional[float] = Query(None, ge=-90.0, le=90.0),
    lon: Optional[float] = Query(None, ge=-180.0, le=180.0),
    label: Optional[str] = Query(None, max_length=120),
):
    """
    Live air quality lookup for ANY city/locality worldwide (or GPS lat/lon)
    via Open-Meteo Geocoding + Copernicus CAMS Air Quality + Weather APIs.
    """
    import requests as http_requests

    resolved_lat = lat
    resolved_lon = lon
    location_name = (label or "").strip()
    q_clean = (q or "").strip()

    if resolved_lat is None or resolved_lon is None:
        if not q_clean:
            raise HTTPException(status_code=400, detail="Provide either 'q' or both 'lat' and 'lon'.")

    cache_key = (
        f"q:{q_clean.lower()}"
        if resolved_lat is None or resolved_lon is None
        else f"ll:{round(resolved_lat, 2)}:{round(resolved_lon, 2)}"
    )
    cached_entry = _ANYWHERE_CACHE.get(cache_key)
    if cached_entry and (time.time() - cached_entry[0]) < _ANYWHERE_CACHE_TTL_SEC:
        return cached_entry[1]

    if resolved_lat is None or resolved_lon is None:
        try:
            geo_resp = http_requests.get(
                "https://geocoding-api.open-meteo.com/v1/search",
                params={"name": q_clean, "count": "1", "language": "en", "format": "json"},
                timeout=6,
            )
            geo_resp.raise_for_status()
            results = geo_resp.json().get("results") or []
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"Geocoding service unavailable: {exc}")

        if not results:
            raise HTTPException(status_code=404, detail=f"No location matched '{q_clean}'.")
        top = results[0]
        resolved_lat = float(top["latitude"])
        resolved_lon = float(top["longitude"])
        parts = [top.get("name"), top.get("admin1"), top.get("country")]
        location_name = ", ".join([str(p) for p in parts if p])
    elif not location_name:
        location_name = f"{resolved_lat:.2f}°, {resolved_lon:.2f}°"

    from concurrent.futures import ThreadPoolExecutor

    def _fetch_aq():
        r = http_requests.get(
            "https://air-quality-api.open-meteo.com/v1/air-quality",
            params={
                "latitude": resolved_lat,
                "longitude": resolved_lon,
                "current": "pm2_5,pm10,nitrogen_dioxide,ozone,sulphur_dioxide,carbon_monoxide",
                "hourly": "pm2_5,pm10",
                "forecast_days": 1,
                "timezone": "auto",
            },
            timeout=6,
        )
        r.raise_for_status()
        return r.json()

    def _fetch_weather():
        try:
            r = http_requests.get(
                "https://api.open-meteo.com/v1/forecast",
                params={
                    "latitude": resolved_lat,
                    "longitude": resolved_lon,
                    "current": "temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m",
                },
                timeout=5,
            )
            if r.ok:
                wc = r.json().get("current") or {}
                return {
                    "temp_c": wc.get("temperature_2m"),
                    "humidity": wc.get("relative_humidity_2m"),
                    "wind_speed": wc.get("wind_speed_10m"),
                    "wind_dir": wc.get("wind_direction_10m"),
                }
        except Exception:
            pass
        return None

    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            aq_future = pool.submit(_fetch_aq)
            w_future = pool.submit(_fetch_weather)
            aq_json = aq_future.result()
            weather_data = w_future.result()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Air quality service unavailable: {exc}")

    cur = aq_json.get("current") or {}
    pm25 = float(cur["pm2_5"]) if cur.get("pm2_5") is not None else None
    pm10 = float(cur["pm10"]) if cur.get("pm10") is not None else None
    no2 = float(cur["nitrogen_dioxide"]) if cur.get("nitrogen_dioxide") is not None else None
    o3 = float(cur["ozone"]) if cur.get("ozone") is not None else None
    so2 = float(cur["sulphur_dioxide"]) if cur.get("sulphur_dioxide") is not None else None
    co_mg = round(float(cur["carbon_monoxide"]) / 1000.0, 3) if cur.get("carbon_monoxide") is not None else None

    aqi_val, category = compute_indian_aqi(pm25=pm25, pm10=pm10, no2=no2, so2=so2, co=co_mg, o3=o3)
    if aqi_val is None:
        category = "Unavailable"

    sub_indices: dict[str, float] = {}
    for pol_label, val, kw in (
        ("PM2.5", pm25, "pm25"),
        ("PM10", pm10, "pm10"),
        ("NO2", no2, "no2"),
        ("O3", o3, "o3"),
        ("SO2", so2, "so2"),
    ):
        if val is not None:
            sub = compute_sub_index(val, kw)
            if sub is not None:
                sub_indices[pol_label] = float(sub)
    dominant_pollutant = max(sub_indices, key=lambda k: sub_indices[k]) if sub_indices else None

    hourly = aq_json.get("hourly") or {}
    h_times = hourly.get("time") or []
    h_pm25 = hourly.get("pm2_5") or []
    h_pm10 = hourly.get("pm10") or []
    outlook = []
    for idx in range(0, min(len(h_times), 24), 4):
        p25 = float(h_pm25[idx]) if idx < len(h_pm25) and h_pm25[idx] is not None else None
        p10 = float(h_pm10[idx]) if idx < len(h_pm10) and h_pm10[idx] is not None else None
        h_aqi, _ = compute_indian_aqi(pm25=p25, pm10=p10)
        if h_aqi is not None:
            outlook.append({
                "time": h_times[idx],
                "aqi": round(h_aqi),
                "pm25": round(p25, 1) if p25 is not None else None,
            })

    payload = {
        "query": q,
        "location_name": location_name,
        "lat": round(resolved_lat, 4),
        "lon": round(resolved_lon, 4),
        "aqi": round(aqi_val) if aqi_val is not None else None,
        "category": category,
        "dominant_pollutant": dominant_pollutant,
        "pollutants": {
            "pm25": round(pm25, 1) if pm25 is not None else None,
            "pm10": round(pm10, 1) if pm10 is not None else None,
            "no2": round(no2, 1) if no2 is not None else None,
            "o3": round(o3, 1) if o3 is not None else None,
            "so2": round(so2, 1) if so2 is not None else None,
            "co": co_mg,
        },
        "weather": weather_data,
        "forecast_outlook": outlook,
        "source": "Open-Meteo Geocoding + Copernicus CAMS Air Quality",
        "source_type": "modelled",
        "fetched_at": datetime.now(timezone.utc).isoformat(),
    }
    _ANYWHERE_CACHE[cache_key] = (time.time(), payload)
    return payload
