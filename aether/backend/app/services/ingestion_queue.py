"""AETHER — Durable DB-backed ingestion queue with retries and dead-letter handling."""

from __future__ import annotations

import json
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models import IngestionJob, IngestionRawPayload

logger = logging.getLogger(__name__)
_MAX_RAW_PAYLOAD_CHARS = 65536


def _now_naive_utc() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def enqueue_ingestion_job(
    db: Session,
    city: str,
    source: str,
    max_attempts: int = 3,
) -> IngestionJob:
    job = IngestionJob(
        city=city,
        source=source,
        status="pending",
        attempts=0,
        max_attempts=max_attempts,
        created_at=_now_naive_utc(),
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    return job


def record_raw_payload(
    db: Session,
    *,
    job_id: Optional[int],
    city: str,
    source: str,
    payload: Any,
    status: str,
    error_message: Optional[str] = None,
) -> IngestionRawPayload:
    serialized: Optional[str] = None
    if payload is not None:
        try:
            serialized = json.dumps(payload, default=str)[:_MAX_RAW_PAYLOAD_CHARS]
        except Exception:
            serialized = str(payload)[:_MAX_RAW_PAYLOAD_CHARS]
    row = IngestionRawPayload(
        job_id=job_id,
        city=city,
        source=source,
        fetched_at=_now_naive_utc(),
        payload_json=serialized,
        status=status,
        error_message=error_message,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def run_ingestion_job(db: Session, job: IngestionJob) -> IngestionJob:
    """Execute a single IngestionJob, persisting raw payload, retries, or dead-letter state."""
    now = _now_naive_utc()
    job.status = "running"
    job.fetched_at = now
    job.attempts = (job.attempts or 0) + 1
    db.commit()

    try:
        if job.source == "waqi":
            from app.services.fetch_waqi import fetch_and_store_waqi

            res = fetch_and_store_waqi(job.city, db)
            ok = res.get("status") == "ok"
            record_raw_payload(
                db,
                job_id=job.id,
                city=job.city,
                source=job.source,
                payload=res,
                status="ok" if ok else "error",
                error_message=None if ok else str(res.get("reason") or res.get("status")),
            )
            if not ok:
                raise RuntimeError(f"WAQI refresh failed: {res.get('reason') or res.get('status')}")
            job.records_inserted = int(res.get("readings_inserted", 0))

        elif job.source == "open_meteo_weather":
            from app.services.fetch_weather import fetch_weather, upsert_weather

            records = fetch_weather(city=job.city, db=db)
            record_raw_payload(
                db,
                job_id=job.id,
                city=job.city,
                source=job.source,
                payload={"count": len(records), "sample": records[:5]},
                status="ok" if records else "error",
                error_message=None if records else "Empty Open-Meteo weather response",
            )
            if not records:
                raise RuntimeError("Empty Open-Meteo weather response")
            job.records_inserted = upsert_weather(records, job.city, db)

        else:
            raise ValueError(f"Unsupported ingestion source: {job.source}")

        job.status = "completed"
        job.completed_at = _now_naive_utc()
        job.next_retry_at = None
        job.last_error = None
        db.commit()
        db.refresh(job)
        return job

    except Exception as exc:
        err_msg = str(exc)
        job.last_error = err_msg
        if (job.attempts or 0) >= (job.max_attempts or 3):
            job.status = "dead_letter"
            job.next_retry_at = None
            logger.error("Ingestion job #%s (%s/%s) moved to dead_letter: %s", job.id, job.city, job.source, err_msg)
        else:
            backoff_sec = 60 * (2 ** max(0, (job.attempts or 1) - 1))
            job.status = "retrying"
            job.next_retry_at = _now_naive_utc() + timedelta(seconds=backoff_sec)
            logger.warning(
                "Ingestion job #%s (%s/%s) scheduled for retry at %s: %s",
                job.id,
                job.city,
                job.source,
                job.next_retry_at,
                err_msg,
            )
        db.commit()
        db.refresh(job)
        return job


def process_due_jobs(db: Session, limit: int = 20) -> list[IngestionJob]:
    """Run all pending jobs and retrying jobs whose next_retry_at has arrived."""
    now = _now_naive_utc()
    due = (
        db.query(IngestionJob)
        .filter(
            (IngestionJob.status == "pending")
            | ((IngestionJob.status == "retrying") & (IngestionJob.next_retry_at <= now))
        )
        .order_by(IngestionJob.created_at.asc())
        .limit(limit)
        .all()
    )
    results = []
    for job in due:
        results.append(run_ingestion_job(db, job))
    return results
