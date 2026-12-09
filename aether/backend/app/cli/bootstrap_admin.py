"""CLI to bootstrap an initial admin or commissioner user without hardcoded credentials.

Usage:
    python -m app.cli.bootstrap_admin --email admin@city.gov.in --role admin
    # Reads AETHER_ADMIN_EMAIL / AETHER_ADMIN_PASSWORD / AETHER_ADMIN_NAME from env if omitted
"""
from __future__ import annotations

import argparse
import getpass
import os
import sys

from app.api.auth import CANONICAL_ROLES, hash_password, validate_password_policy
from app.database import SessionLocal, create_tables
from app.models import User


def bootstrap_admin(email: str, password: str, name: str = "Platform Admin", role: str = "admin") -> User:
    clean_email = email.strip().lower()
    clean_role = role.strip().lower()
    if clean_role not in CANONICAL_ROLES:
        raise ValueError(f"Invalid role '{clean_role}'. Must be one of: {', '.join(CANONICAL_ROLES)}")
    validate_password_policy(password)

    create_tables()
    db = SessionLocal()
    try:
        user = db.query(User).filter(User.email == clean_email).first()
        if user:
            user.role = clean_role
            user.password_hash = hash_password(password)
            user.is_active = True
            user.email_verified = True
            if name.strip():
                user.name = name.strip()
        else:
            user = User(
                email=clean_email,
                name=name.strip() or "Platform Admin",
                role=clean_role,
                password_hash=hash_password(password),
                is_active=True,
                email_verified=True,
            )
            db.add(user)
        db.commit()
        db.refresh(user)
        return user
    finally:
        db.close()


def main() -> int:
    parser = argparse.ArgumentParser(description="Bootstrap an AETHER admin or commissioner account.")
    parser.add_argument("--email", default=os.environ.get("AETHER_ADMIN_EMAIL", ""))
    parser.add_argument("--password", default=os.environ.get("AETHER_ADMIN_PASSWORD", ""))
    parser.add_argument("--name", default=os.environ.get("AETHER_ADMIN_NAME", "Platform Admin"))
    parser.add_argument("--role", default="admin", choices=CANONICAL_ROLES)
    args = parser.parse_args()

    email = args.email or input("Admin email: ").strip()
    password = args.password or getpass.getpass("Admin password (min 10 chars): ")
    user = bootstrap_admin(email=email, password=password, name=args.name, role=args.role)
    print(f"Bootstrapped user id={user.id} email={user.email} role={user.role}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
