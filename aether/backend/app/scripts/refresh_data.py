"""AETHER — Data refresh script (called on startup and by scheduler)."""

from __future__ import annotations

import logging

from sqlalchemy.orm import Session


logger = logging.getLogger(__name__)

# Module-level status registry — read by the health endpoint
LAST_REFRESH_STATUS: dict[str, dict] = {}


def refresh_city_data(city: str, db: Session) -> dict:
    """Run durable ingestion jobs (WAQI + Open-Meteo weather) for a single city."""
    from app.services.ingestion_queue import enqueue_ingestion_job, process_due_jobs, run_ingestion_job

    process_due_jobs(db)
    waqi_job = run_ingestion_job(db, enqueue_ingestion_job(db, city, "waqi"))
    weather_job = run_ingestion_job(db, enqueue_ingestion_job(db, city, "open_meteo_weather"))

    waqi_status = {
        "status": "ok" if waqi_job.status == "completed" else waqi_job.status,
        "readings_inserted": waqi_job.records_inserted,
        "fetched_at": waqi_job.fetched_at.isoformat() if waqi_job.fetched_at else None,
        "reason": waqi_job.last_error,
        "job_id": waqi_job.id,
    }
    LAST_REFRESH_STATUS[city] = waqi_status
    return {
        "waqi": waqi_status,
        "weather_job": {"id": weather_job.id, "status": weather_job.status, "records_inserted": weather_job.records_inserted},
    }


def _backfill_missing_pollutants(city: str, db: Session) -> None:
    """Fill missing pollutant channels on latest readings using Open-Meteo AQ so dominant_pollutant is accurate."""
    from sqlalchemy import func
    from app.models import Reading, Station
    from app.services.fetch_waqi import fetch_city_open_meteo_pollutants

    station_ids = [s.id for s in db.query(Station.id).filter(Station.city == city, Station.active).all()]
    if not station_ids:
        return
    latest_subq = (
        db.query(Reading.station_id, func.max(Reading.measured_at).label("max_ts"))
        .filter(Reading.station_id.in_(station_ids))
        .group_by(Reading.station_id)
        .subquery()
    )
    latest_rows = (
        db.query(Reading)
        .join(latest_subq, (Reading.station_id == latest_subq.c.station_id) & (Reading.measured_at == latest_subq.c.max_ts))
        .all()
    )
    rows_missing = [r for r in latest_rows if r.pm25 is None and r.pm10 is None and r.no2 is None]
    if not rows_missing:
        return
    aq = fetch_city_open_meteo_pollutants(city)
    if not aq:
        return
    for r in rows_missing:
        r.pm25 = r.pm25 if r.pm25 is not None else aq.get("pm25")
        r.pm10 = r.pm10 if r.pm10 is not None else aq.get("pm10")
        r.no2 = r.no2 if r.no2 is not None else aq.get("no2")
        r.o3 = r.o3 if r.o3 is not None else aq.get("o3")
        r.so2 = r.so2 if r.so2 is not None else aq.get("so2")
        r.co = r.co if r.co is not None else aq.get("co")
        if r.source == "waqi":
            r.source = "waqi+open_meteo_aq"
    db.commit()


def _fallback_open_meteo_aq_readings(city: str, db: Session) -> int:
    """Insert Open-Meteo Air Quality readings per station when WAQI is temporarily unreachable."""
    from datetime import datetime, timedelta, timezone
    from app.models import Reading, Station
    from app.services.fetch_waqi import (
        fetch_city_open_meteo_pollutants,
        fetch_stations_open_meteo_pollutants,
    )
    from app.utils.aqi_utils import compute_indian_aqi

    stations = db.query(Station).filter(Station.city == city, Station.active).all()
    if not stations:
        return 0

    now = datetime.now(timezone.utc).replace(tzinfo=None, second=0, microsecond=0)
    fresh_cutoff = now - timedelta(minutes=180)
    station_ids = [s.id for s in stations]
    fresh_waqi_station_ids = {
        row[0]
        for row in db.query(Reading.station_id)
        .filter(
            Reading.station_id.in_(station_ids),
            Reading.source.in_(["waqi", "waqi+open_meteo_aq"]),
            Reading.measured_at >= fresh_cutoff,
        )
        .distinct()
        .all()
    }

    station_aq_map = fetch_stations_open_meteo_pollutants(stations)
    city_fallback_aq: dict[str, float | None] | None = None
    if not station_aq_map:
        city_fallback_aq = fetch_city_open_meteo_pollutants(city)
        if not city_fallback_aq:
            return 0

    inserted = 0
    for st in stations:
        if st.id in fresh_waqi_station_ids:
            continue
        aq = station_aq_map.get(st.id) or city_fallback_aq
        if not aq:
            continue
        aqi_val, cat = compute_indian_aqi(
            pm25=aq.get("pm25"),
            pm10=aq.get("pm10"),
            no2=aq.get("no2"),
            so2=aq.get("so2"),
            co=aq.get("co"),
            o3=aq.get("o3"),
        )
        if aqi_val is None:
            continue
        db.add(Reading(
            station_id=st.id,
            measured_at=now,
            pm25=aq.get("pm25"),
            pm10=aq.get("pm10"),
            no2=aq.get("no2"),
            so2=aq.get("so2"),
            co=aq.get("co"),
            o3=aq.get("o3"),
            aqi=float(aqi_val),
            category=cat,
            source="open_meteo_aq",
            quality_flag="valid",
        ))
        inserted += 1
    db.commit()
    return inserted


def refresh_all(db: Session) -> dict:
    """
    Fetch latest AQI + weather data for all cities via durable ingestion jobs.
    Returns summary dict including `needs_retry` when any city had transient WAQI failure.
    """
    cities = ["Kolkata", "Delhi", "Mumbai"]
    needs_retry = False
    summary: dict[str, dict] = {}

    for city in cities:
        try:
            city_res = refresh_city_data(city, db)
            waqi_result = city_res["waqi"]
            summary[city] = waqi_result

            if waqi_result["status"] != "ok" or waqi_result.get("readings_inserted", 0) == 0:
                needs_retry = True
                try:
                    from app.services.fetch_openaq import fetch_and_store_openaq

                    oaq_res = fetch_and_store_openaq(city, db)
                    if oaq_res.get("readings_inserted", 0) > 0:
                        logger.info(f"Inserted {oaq_res['readings_inserted']} OpenAQ v3 readings for {city}")
                    else:
                        logger.warning(
                            f"WAQI returned no new readings for {city} ({waqi_result.get('reason', 'all_stations_empty')}). Keeping existing real station readings (marked delayed/stale until next update)."
                        )
                except Exception as oaq_exc:
                    logger.warning(f"OpenAQ v3 fallback skipped for {city}: {oaq_exc}")
            else:
                try:
                    _backfill_missing_pollutants(city, db)
                except Exception as bf_exc:
                    logger.debug(f"Pollutant backfill skipped for {city}: {bf_exc}")

            # ── Verification: OpenAQ/Municipal verification baseline ───────
            try:
                from app.services.fetch_verification import fetch_and_store_verification

                fetch_and_store_verification(city, db)
            except Exception as ev:
                logger.error(f"Failed to ingest verification baseline for {city}: {ev}")

            # ── Enforcement: automated spike detection ─────────────────────
            from app.services.enforcement_scorer import detect_spikes_and_auto_escalate

            anomalies = detect_spikes_and_auto_escalate(db, city)
            if anomalies > 0:
                logger.info(
                    f"🚨 Spike detection: {anomalies} enforcement actions created for {city}"
                )

            # ── Citizen Alerts: evaluate subscription thresholds ───────────
            try:
                from app.services.citizen_notifier import evaluate_citizen_alerts

                evaluate_citizen_alerts(db, city)
            except Exception as ec:
                logger.error(f"Failed to evaluate citizen alerts for {city}: {ec}")

            logger.info(f"✅ Refreshed data for {city} (WAQI: {waqi_result['status']})")

        except Exception as e:
            needs_retry = True
            logger.error(f"Error refreshing {city}: {e}")
            LAST_REFRESH_STATUS[city] = {"status": "error", "reason": str(e)}
            summary[city] = LAST_REFRESH_STATUS[city]

    return {"cities": summary, "needs_retry": needs_retry}


if __name__ == "__main__":
    from app.database import SessionLocal, create_tables

    create_tables()
    db = SessionLocal()
    refresh_all(db)
    db.close()
    print("✅ Data refresh complete")
