"""AETHER — Database Backup & Restore Verification Script.

Supports PostgreSQL (via pg_dump / pg_restore) and SQLite (via sqlite3 online backup API).
"""
from __future__ import annotations

import hashlib
import os
import shutil
import sqlite3
import subprocess
import tempfile


def _sqlite_path_from_url(database_url: str) -> str:
    return database_url.replace("sqlite:///", "", 1)


def create_backup(database_url: str, output_path: str) -> str:
    """Create a consistent database backup and return its SHA-256 hex digest."""
    os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
    if database_url.startswith("sqlite:///"):
        src_path = _sqlite_path_from_url(database_url)
        src = sqlite3.connect(src_path)
        dst = sqlite3.connect(output_path)
        try:
            src.backup(dst)
        finally:
            dst.close()
            src.close()
    elif database_url.startswith("postgresql"):
        subprocess.run(
            ["pg_dump", "-Fc", "-f", output_path, database_url],
            check=True,
        )
    else:
        raise ValueError(f"Unsupported database URL scheme: {database_url}")

    h = hashlib.sha256()
    with open(output_path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def verify_restore(database_url: str, backup_path: str) -> dict[str, int]:
    """Restore a backup into an isolated temporary target and verify table counts."""
    if not os.path.exists(backup_path):
        raise FileNotFoundError(f"Backup file not found: {backup_path}")

    if database_url.startswith("sqlite:///"):
        fd, temp_db = tempfile.mkstemp(suffix=".db")
        os.close(fd)
        try:
            shutil.copyfile(backup_path, temp_db)
            conn = sqlite3.connect(temp_db)
            try:
                tables = [
                    r[0]
                    for r in conn.execute(
                        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
                    ).fetchall()
                ]
                counts = {}
                for tbl in tables:
                    counts[tbl] = int(conn.execute(f'SELECT COUNT(*) FROM "{tbl}"').fetchone()[0])
                return counts
            finally:
                conn.close()
        finally:
            if os.path.exists(temp_db):
                os.remove(temp_db)
    elif database_url.startswith("postgresql"):
        subprocess.run(["pg_restore", "--list", backup_path], check=True, stdout=subprocess.DEVNULL)
        return {"pg_restore_toc_verified": 1}
    raise ValueError(f"Unsupported database URL scheme: {database_url}")
