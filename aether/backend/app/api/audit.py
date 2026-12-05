"""AETHER — Immutable Audit Log Query Endpoints."""

from __future__ import annotations

import json
from typing import Any, Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.auth import require_role
from app.database import get_db
from app.models import AuditEvent
from app.services.audit import compute_event_hash

router = APIRouter(prefix="/api/audit", tags=["Audit"])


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

    events: list[dict[str, Any]] = []
    chain_valid = True
    for ev in rows:
        created_naive = ev.created_at.replace(tzinfo=None) if ev.created_at.tzinfo else ev.created_at
        expected = compute_event_hash(
            prev_hash=ev.prev_hash or "GENESIS",
            actor_username=ev.actor_username,
            actor_role=ev.actor_role,
            action=ev.action,
            entity_type=ev.entity_type,
            entity_id=ev.entity_id,
            city=ev.city,
            details_json=ev.details_json,
            created_at_iso=created_naive.isoformat(),
        )
        if expected != ev.event_hash:
            chain_valid = False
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
