"""CLI tool to create or promote an AETHER user safely (prompts for password)."""

from __future__ import annotations

import argparse
import getpass
import sys

from app.api.auth import hash_password, validate_password_policy
from app.database import SessionLocal
from app.models import User


def main() -> int:
    parser = argparse.ArgumentParser(description="Create an AETHER user with an interactive password prompt.")
    parser.add_argument("--email", required=True, help="User email address")
    parser.add_argument("--name", required=True, help="Full display name")
    parser.add_argument(
        "--role",
        required=True,
        choices=["citizen", "field_officer", "commissioner"],
        help="Assigned RBAC role",
    )
    args = parser.parse_args()

    email = args.email.strip().lower()
    name = args.name.strip()
    if "@" not in email or not name:
        print("Error: valid --email and --name are required.", file=sys.stderr)
        return 1

    pw1 = getpass.getpass("Password (10-128 chars): ")
    pw2 = getpass.getpass("Confirm password: ")
    if pw1 != pw2:
        print("Error: passwords do not match.", file=sys.stderr)
        return 1
    try:
        validate_password_policy(pw1)
    except ValueError as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    db = SessionLocal()
    try:
        existing = db.query(User).filter(User.email == email).first()
        if existing:
            existing.name = name
            existing.role = args.role
            existing.password_hash = hash_password(pw1)
            existing.is_active = True
            db.commit()
            print(f"Updated user {email} with role '{args.role}'.")
        else:
            db.add(
                User(
                    email=email,
                    name=name,
                    role=args.role,
                    password_hash=hash_password(pw1),
                    is_active=True,
                    email_verified=True,
                )
            )
            db.commit()
            print(f"Created user {email} with role '{args.role}'.")
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
