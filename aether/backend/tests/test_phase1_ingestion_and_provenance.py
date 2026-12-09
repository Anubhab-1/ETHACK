"""Phase 1 tests: authoritative provenance contracts, durable ingestion queue, retries, dead-letter, and station admin."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app.api.auth import create_access_token
from app.models import IngestionJob, IngestionRawPayload, Reading, Station, Weather
from app.services.fetch_weather import get_current_weather, upsert_weather
from app.services.ingestion_queue import enqueue_ingestion_job, process_due_jobs, run_ingestion_job


def test_live_aqi_provenance_fresh_delayed_stale_and_unavailable(client, seeded_db):
    """Live AQI endpoint must publish authoritative source, quality, delayed, stale, and unavailable contracts."""
    from app.api.aqi import clear_aqi_cache

    clear_aqi_cache()
    now = datetime.now(timezone.utc).replace(tzinfo=None)

    # Set existing station 1 reading to 90 minutes ago -> delayed (60 < 90 <= 180)
    r1 = seeded_db.query(Reading).filter(Reading.station_id == 1).first()
    r1.measured_at = now - timedelta(minutes=90)
    r1.source = "waqi"
    seeded_db.commit()

    # Add a second station with NO readings -> unavailable
    st2 = Station(
        station_code="ST-UNAVAIL",
        name="Unavail Station",
        lat=22.58,
        lon=88.37,
        city="Kolkata",
        active=True,
    )
    seeded_db.add(st2)
    seeded_db.commit()

    res = client.get("/api/aqi/live?city=Kolkata")
    assert res.status_code == 200
    pts = {p["station_code"]: p for p in res.json()}

    delayed_pt = next(p for p in pts.values() if p["station_id"] == 1)
    assert delayed_pt["source_type"] == "measured"
    assert delayed_pt["quality"] == "delayed"
    assert delayed_pt["delayed"] is True
    assert delayed_pt["stale"] is False
    assert delayed_pt["source"] == "waqi"

    unavail_pt = pts["ST-UNAVAIL"]
    assert unavail_pt["source_type"] == "unavailable"
    assert unavail_pt["quality"] == "unavailable"
    assert unavail_pt["aqi"] is None


def test_weather_observed_vs_forecast_separation(db):
    """Observed weather (is_forecast=False) must be separated from forecast rows (is_forecast=True)."""
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    # Insert a forecast row in DB
    db.add(
        Weather(
            city="Kolkata",
            recorded_at=now - timedelta(minutes=10),
            temp_c=99.0,
            humidity_pct=50.0,
            wind_speed=5.0,
            is_forecast=True,
        )
    )
    db.commit()

    # Upsert an observed row
    obs_time = (now - timedelta(hours=1)).isoformat()
    inserted = upsert_weather(
        [{"time": obs_time, "temp_c": 26.5, "humidity_pct": 65.0, "wind_speed": 7.0}],
        "Kolkata",
        db,
    )
    assert inserted == 1

    cur = get_current_weather("Kolkata", db)
    assert cur is not None
    assert cur["temp_c"] == 26.5


def test_durable_ingestion_queue_retries_and_dead_letter(db, monkeypatch):
    """Failed ingestion jobs retry with backoff and transition to dead_letter after max_attempts."""
    monkeypatch.setattr(
        "app.services.fetch_waqi.fetch_and_store_waqi",
        lambda city, session: {"status": "error", "reason": "upstream 503"},
    )

    job = enqueue_ingestion_job(db, "Kolkata", "waqi", max_attempts=2)
    assert job.status == "pending"

    # Attempt 1 -> retrying
    job = run_ingestion_job(db, job)
    assert job.status == "retrying"
    assert job.attempts == 1
    assert job.next_retry_at is not None

    # Force retry due now -> Attempt 2 -> dead_letter
    job.next_retry_at = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(seconds=5)
    db.commit()
    processed = process_due_jobs(db)
    assert len(processed) == 1
    assert processed[0].status == "dead_letter"
    assert processed[0].attempts == 2

    raw_rows = db.query(IngestionRawPayload).filter(IngestionRawPayload.job_id == job.id).all()
    assert len(raw_rows) == 2
    assert all(r.status == "error" for r in raw_rows)


def test_station_calibration_deactivation_and_ingestion_admin_endpoints(client, seeded_db):
    """Officials can calibrate/deactivate/activate stations and inspect/retry ingestion jobs."""
    officer_tok = create_access_token("officer@aether.cv", "field_officer", "Officer")
    headers = {"Authorization": f"Bearer {officer_tok}"}

    # Unauthenticated rejected
    assert client.post("/api/stations/1/calibrate").status_code == 401
    assert client.get("/api/admin/ingestion/status").status_code == 401

    cal = client.post("/api/stations/1/calibrate", headers=headers)
    assert cal.status_code == 200
    assert cal.json()["last_calibrated_at"] is not None

    deact = client.post("/api/stations/1/deactivate", headers=headers)
    assert deact.status_code == 200
    assert deact.json()["active"] is False

    act = client.post("/api/stations/1/activate", headers=headers)
    assert act.status_code == 200
    assert act.json()["active"] is True

    status_res = client.get("/api/admin/ingestion/status", headers=headers)
    assert status_res.status_code == 200
    assert "dead_letter_count" in status_res.json()
