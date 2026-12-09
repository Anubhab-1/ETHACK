"""CLI tool to change an existing user's RBAC role."""

from __future__ import annotations

import argparse
import sys

from app.database import SessionLocal
from app.models import User
from app.services.audit import record_audit_event
from app.services.cache_store import set_user_revoked_before


def set_user_role(email: str, role: str, db) -> User:
    if role not in ("citizen", "field_officer", "commissioner"):
        raise ValueError(f"Invalid role: {role}")
    norm_email = email.strip().lower()
    user = db.query(User).filter(User.email == norm_email).first()
    if not user:
        raise ValueError(f"User not found: {norm_email}")
    prev_role = user.role
    user.role = role
    db.commit()
    set_user_revoked_before(user.id)
    record_audit_event(
        db,
        actor_username="cli:set_role",
        actor_role="system",
        action="auth.role_changed_cli",
        entity_type="user",
        entity_id=user.id,
        details={"previous_role": prev_role, "new_role": role},
        commit=True,
    )
    return user


def main() -> int:
    parser = argparse.ArgumentParser(description="Assign RBAC role to an existing AETHER user.")
    parser.add_argument("--email", required=True, help="Target user email address")
    parser.add_argument(
        "--role",
        required=True,
        choices=["citizen", "field_officer", "commissioner"],
        help="New RBAC role",
    )
    args = parser.parse_args()

    db = SessionLocal()
    try:
        user = set_user_role(args.email, args.role, db)
        print(f"Updated role for {user.email} to '{user.role}'.")
        return 0
    except ValueError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
