"""AETHER — Observability & Quality Endpoints."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.auth import require_role
from app.database import get_db
from app.services.observability import (
    evaluate_alert_thresholds,
    get_observability_summary,
    run_synthetic_transactions,
)

router = APIRouter(prefix="/api/observability", tags=["Observability"])


@router.get("/summary")
def observability_summary(
    db: Session = Depends(get_db),
    _user: dict[str, Any] = Depends(require_role("admin", "commissioner")),
):
    """Return API latency/error dashboard, ingestion freshness, completeness, model drift, synthetic checks, and alerts."""
    return get_observability_summary(db)


@router.get("/alerts")
def observability_alerts(
    db: Session = Depends(get_db),
    _user: dict[str, Any] = Depends(require_role("admin", "commissioner")),
):
    """Return active alert threshold evaluations for WAQI, weather, Redis, PostgreSQL, and disk."""
    return {"alerts": evaluate_alert_thresholds(db)}


@router.post("/synthetic-check")
def trigger_synthetic_check(
    db: Session = Depends(get_db),
    _user: dict[str, Any] = Depends(require_role("admin", "commissioner")),
):
    """Run an on-demand synthetic transaction check."""
    return run_synthetic_transactions(db)
