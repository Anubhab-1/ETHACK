"""AETHER — Immutable Audit Log Query Endpoints."""

from __future__ import annotations

import csv
import io
import json
import os
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.api.auth import require_role
from app.database import get_db
from app.models import AuditEvent
from app.services.audit import compute_event_hash, record_audit_event

router = APIRouter(prefix="/api/audit", tags=["Audit"])
DEFAULT_AUDIT_RETENTION_DAYS = int(os.environ.get("AETHER_AUDIT_RETENTION_DAYS", "365"))


@router.get("")
def list_audit_events(
    city: Optional[str] = Query(None),
    action: Optional[str] = Query(None),
    entity_type: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
    _user: dict[str, Any] = Depends(require_role("admin", "commissioner")),
) -> dict[str, Any]:
    """Return tamper-evident audit log entries for commissioners and admins."""
    query = db.query(AuditEvent)
    if city:
        query = query.filter(AuditEvent.city == city)
    if action:
        query = query.filter(AuditEvent.action == action)
    if entity_type:
        query = query.filter(AuditEvent.entity_type == entity_type)

    rows = query.order_by(AuditEvent.id.desc()).limit(limit).all()

    # Verify integrity of the entire global chain (prev_hash linkage + row digest)
    chain_valid = True
    expected_prev = "GENESIS"
    for full_ev in db.query(AuditEvent).order_by(AuditEvent.id.asc()).all():
        created_naive = (
            full_ev.created_at.replace(tzinfo=None)
            if full_ev.created_at.tzinfo
            else full_ev.created_at
        )
        if (full_ev.prev_hash or "GENESIS") != expected_prev:
            chain_valid = False
        expected_hash = compute_event_hash(
            prev_hash=full_ev.prev_hash or "GENESIS",
            actor_username=full_ev.actor_username,
            actor_role=full_ev.actor_role,
            action=full_ev.action,
            entity_type=full_ev.entity_type,
            entity_id=full_ev.entity_id,
            city=full_ev.city,
            details_json=full_ev.details_json,
            created_at_iso=created_naive.isoformat(),
        )
        if expected_hash != full_ev.event_hash:
            chain_valid = False
        expected_prev = full_ev.event_hash

    events: list[dict[str, Any]] = []
    for ev in rows:
        events.append(
            {
                "id": ev.id,
                "actor_username": ev.actor_username,
                "actor_role": ev.actor_role,
                "action": ev.action,
                "entity_type": ev.entity_type,
                "entity_id": ev.entity_id,
                "city": ev.city,
                "details": json.loads(ev.details_json) if ev.details_json else None,
                "prev_hash": ev.prev_hash,
                "event_hash": ev.event_hash,
                "created_at": ev.created_at.isoformat(),
            }
        )

    return {
        "count": len(events),
        "chain_verified": chain_valid,
        "events": events,
    }


@router.get("/export")
def export_audit_events(
    format: str = Query("json", pattern="^(json|csv)$"),
    city: Optional[str] = Query(None),
    limit: int = Query(1000, ge=1, le=10000),
    db: Session = Depends(get_db),
    _user: dict[str, Any] = Depends(require_role("admin", "commissioner")),
):
    """Export tamper-evident audit logs in JSON or CSV format for compliance and investigation."""
    query = db.query(AuditEvent)
    if city:
        query = query.filter(AuditEvent.city == city)
    rows = query.order_by(AuditEvent.id.asc()).limit(limit).all()

    if format == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow([
            "id", "created_at", "actor_username", "actor_role",
            "action", "entity_type", "entity_id", "city",
            "prev_hash", "event_hash", "details_json",
        ])
        for ev in rows:
            writer.writerow([
                ev.id,
                ev.created_at.isoformat() if ev.created_at else "",
                ev.actor_username,
                ev.actor_role,
                ev.action,
                ev.entity_type,
                ev.entity_id or "",
                ev.city or "",
                ev.prev_hash or "",
                ev.event_hash,
                ev.details_json or "",
            ])
        buf.seek(0)
        return StreamingResponse(
            iter([buf.getvalue()]),
            media_type="text/csv",
            headers={"Content-Disposition": 'attachment; filename="aether-audit-export.csv"'},
        )

    payload = {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "count": len(rows),
        "events": [
            {
                "id": ev.id,
                "actor_username": ev.actor_username,
                "actor_role": ev.actor_role,
                "action": ev.action,
                "entity_type": ev.entity_type,
                "entity_id": ev.entity_id,
                "city": ev.city,
                "details": json.loads(ev.details_json) if ev.details_json else None,
                "prev_hash": ev.prev_hash,
                "event_hash": ev.event_hash,
                "created_at": ev.created_at.isoformat() if ev.created_at else None,
            }
            for ev in rows
        ],
    }
    return StreamingResponse(
        iter([json.dumps(payload, indent=2)]),
        media_type="application/json",
        headers={"Content-Disposition": 'attachment; filename="aether-audit-export.json"'},
    )


@router.get("/retention")
def get_audit_retention(
    db: Session = Depends(get_db),
    _user: dict[str, Any] = Depends(require_role("admin", "commissioner")),
):
    """Return audit retention policy and event volume statistics."""
    total = db.query(AuditEvent).count()
    cutoff = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=DEFAULT_AUDIT_RETENTION_DAYS)
    expired_count = db.query(AuditEvent).filter(AuditEvent.created_at < cutoff).count()
    return {
        "retention_days": DEFAULT_AUDIT_RETENTION_DAYS,
        "total_events": total,
        "expired_events": expired_count,
    }


@router.post("/retention/prune")
def prune_expired_audit_events(
    retention_days: int = Query(DEFAULT_AUDIT_RETENTION_DAYS, ge=30, le=3650),
    db: Session = Depends(get_db),
    actor: dict[str, Any] = Depends(require_role("admin")),
):
    """Prune audit events older than retention_days (minimum 30 days) and log the retention action."""
    cutoff = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=retention_days)
    deleted = (
        db.query(AuditEvent)
        .filter(AuditEvent.created_at < cutoff)
        .delete(synchronize_session=False)
    )
    db.commit()
    record_audit_event(
        db,
        actor_username=str(actor.get("sub", "admin")) if actor else "admin",
        actor_role=str(actor.get("role", "admin")) if actor else "admin",
        action="audit.retention_pruned",
        entity_type="audit_events",
        details={"retention_days": retention_days, "deleted_count": deleted},
        commit=True,
    )
    return {"status": "pruned", "retention_days": retention_days, "deleted_count": deleted}
