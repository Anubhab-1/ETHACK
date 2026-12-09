"""List and optionally deactivate legacy @aether.cv demo accounts."""

from __future__ import annotations

import argparse

from app.database import SessionLocal
from app.models import User


def main() -> int:
    parser = argparse.ArgumentParser(
        description="List legacy @aether.cv demo accounts; pass --confirm to deactivate them."
    )
    parser.add_argument(
        "--confirm",
        action="store_true",
        help="Actually set is_active=False on matching @aether.cv accounts.",
    )
    args = parser.parse_args()

    db = SessionLocal()
    try:
        accounts = db.query(User).filter(User.email.like("%@aether.cv")).order_by(User.id.asc()).all()
        if not accounts:
            print("No @aether.cv accounts found.")
            return 0

        print(f"Found {len(accounts)} @aether.cv account(s):")
        for acc in accounts:
            status = "active" if acc.is_active else "inactive"
            print(f"  - id={acc.id} email={acc.email} role={acc.role} status={status}")

        if not args.confirm:
            print("Dry run only. Re-run with --confirm to deactivate active demo accounts.")
            return 0

        changed = 0
        for acc in accounts:
            if acc.is_active:
                acc.is_active = False
                changed += 1
        db.commit()
        print(f"Deactivated {changed} account(s).")
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
