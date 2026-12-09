"""CLI tool to reset a user's password safely (hidden prompt, revokes active sessions)."""

from __future__ import annotations

import argparse
import getpass
import sys

from app.api.auth import hash_password, validate_password_policy
from app.database import SessionLocal
from app.models import User
from app.services.audit import record_audit_event
from app.services.cache_store import set_user_revoked_before


def reset_user_password(email: str, new_password: str, db) -> User:
    norm_email = email.strip().lower()
    validate_password_policy(new_password)
    user = db.query(User).filter(User.email == norm_email).first()
    if not user:
        raise ValueError(f"User not found: {norm_email}")
    user.password_hash = hash_password(new_password)
    db.commit()
    set_user_revoked_before(user.id)
    record_audit_event(
        db,
        actor_username="cli:reset_password",
        actor_role="system",
        action="auth.password_reset_cli",
        entity_type="user",
        entity_id=user.id,
        commit=True,
    )
    return user


def main() -> int:
    parser = argparse.ArgumentParser(description="Reset an AETHER user's password interactively.")
    parser.add_argument("--email", required=True, help="Target user email address")
    args = parser.parse_args()

    pw1 = getpass.getpass("New password (10-128 chars): ")
    pw2 = getpass.getpass("Confirm new password: ")
    if pw1 != pw2:
        print("Error: passwords do not match.", file=sys.stderr)
        return 1

    db = SessionLocal()
    try:
        user = reset_user_password(args.email, pw1, db)
        print(f"Password updated and active sessions revoked for {user.email}.")
        return 0
    except ValueError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
