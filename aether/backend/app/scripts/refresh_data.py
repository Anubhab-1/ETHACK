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


def refresh_all(db: Session):
    """
    Fetch latest AQI + weather data for all cities via durable ingestion jobs.
    """
    cities = ["Kolkata", "Delhi", "Mumbai"]

    for city in cities:
        try:
            city_res = refresh_city_data(city, db)
            waqi_result = city_res["waqi"]

            if waqi_result["status"] != "ok":
                logger.warning(
                    f"WAQI unavailable for {city} ({waqi_result.get('reason')})."
                )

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
            logger.error(f"Error refreshing {city}: {e}")
            LAST_REFRESH_STATUS[city] = {"status": "error", "reason": str(e)}


if __name__ == "__main__":
    from app.database import SessionLocal, create_tables

    create_tables()
    db = SessionLocal()
    refresh_all(db)
    db.close()
    print("✅ Data refresh complete")
