"""AETHER — Tamper-Evident Immutable Audit Log Service."""

from __future__ import annotations

import hashlib
import json
import logging
from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy.orm import Session

from app.models import AuditEvent

logger = logging.getLogger(__name__)


def compute_event_hash(
    *,
    prev_hash: str,
    actor_username: str,
    actor_role: str,
    action: str,
    entity_type: str,
    entity_id: Optional[str],
    city: Optional[str],
    details_json: Optional[str],
    created_at_iso: str,
) -> str:
    """Compute SHA-256 chain digest for an audit event."""
    payload = "|".join(
        [
            prev_hash,
            actor_username,
            actor_role,
            action,
            entity_type,
            entity_id or "",
            city or "",
            details_json or "",
            created_at_iso,
        ]
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _sanitize_audit_details(details: Optional[dict[str, Any]]) -> Optional[str]:
    if not details:
        return None
    import os

    sanitized = dict(details)
    for ip_key in ("ip", "client_ip"):
        if ip_key in sanitized and sanitized[ip_key]:
            salt = os.environ.get("AETHER_AUDIT_SALT", "aether-dpdp-salt")
            digest = hashlib.sha256(f"{salt}:{sanitized[ip_key]}".encode("utf-8")).hexdigest()[:16]
            sanitized.pop(ip_key)
            sanitized["ip_hash"] = digest
    return json.dumps(sanitized, sort_keys=True, default=str)


def record_audit_event(
    db: Session,
    *,
    actor_username: str,
    actor_role: str,
    action: str,
    entity_type: str,
    entity_id: Optional[str | int] = None,
    city: Optional[str] = None,
    details: Optional[dict[str, Any]] = None,
    commit: bool = False,
) -> AuditEvent:
    """Append a hash-chained AuditEvent record to the database session."""
    last_event = db.query(AuditEvent).order_by(AuditEvent.id.desc()).first()
    prev_hash = last_event.event_hash if last_event else "GENESIS"
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    entity_id_str = str(entity_id) if entity_id is not None else None
    details_str = _sanitize_audit_details(details)

    event_hash = compute_event_hash(
        prev_hash=prev_hash,
        actor_username=actor_username,
        actor_role=actor_role,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id_str,
        city=city,
        details_json=details_str,
        created_at_iso=now.isoformat(),
    )

    ev = AuditEvent(
        actor_username=actor_username,
        actor_role=actor_role,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id_str,
        city=city,
        details_json=details_str,
        prev_hash=prev_hash,
        event_hash=event_hash,
        created_at=now,
    )
    db.add(ev)
    if commit:
        db.commit()
        db.refresh(ev)
    else:
        db.flush()
    return ev
