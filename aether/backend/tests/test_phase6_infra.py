"""Phase 6 tests: health/startup/readiness probes, distributed locks, DB backup/restore, migrations, and infra manifests."""
from __future__ import annotations

import os
import sqlite3
import tempfile
from pathlib import Path

from alembic import command
from alembic.config import Config

from app.services.cache_store import acquire_distributed_lock, release_distributed_lock


def test_health_startup_and_readiness_shutdown(client):
    assert client.get("/api/health").status_code == 200
    startup = client.get("/api/health/startup")
    assert startup.status_code == 200
    assert startup.json()["status"] == "started"

    ready = client.get("/api/health/ready")
    assert ready.status_code == 200
    assert ready.json()["status"] == "ready"

    # Simulate graceful shutdown draining
    client.app.state.shutting_down = True
    try:
        draining = client.get("/api/health/ready")
        assert draining.status_code == 503
        assert draining.json()["status"] == "shutting_down"
    finally:
        client.app.state.shutting_down = False


def test_distributed_lock_mutual_exclusion_and_owner_release():
    tok1 = acquire_distributed_lock("phase6:test_lock", ttl_seconds=30)
    assert tok1 is not None

    # Second worker cannot acquire while held
    assert acquire_distributed_lock("phase6:test_lock", ttl_seconds=30) is None

    # Wrong token cannot release
    assert release_distributed_lock("phase6:test_lock", "wrong-token") is False

    # Owner releases and lock becomes available again
    assert release_distributed_lock("phase6:test_lock", tok1) is True
    tok2 = acquire_distributed_lock("phase6:test_lock", ttl_seconds=30)
    assert tok2 is not None
    assert release_distributed_lock("phase6:test_lock", tok2) is True


def test_sqlite_backup_and_restore_verification():
    from scripts.backup_and_verify_restore import create_backup, verify_restore

    with tempfile.TemporaryDirectory() as tmpdir:
        db_path = os.path.join(tmpdir, "source.db")
        backup_path = os.path.join(tmpdir, "backup.db")
        conn = sqlite3.connect(db_path)
        conn.execute("CREATE TABLE wards (id INTEGER PRIMARY KEY, name TEXT)")
        conn.execute("INSERT INTO wards (id, name) VALUES (1, 'Park Street')")
        conn.commit()
        conn.close()

        digest = create_backup(f"sqlite:///{db_path}", backup_path)
        assert len(digest) == 64

        counts = verify_restore(f"sqlite:///{db_path}", backup_path)
        assert counts["wards"] == 1


def test_alembic_reversible_upgrade_downgrade_upgrade():
    backend_dir = Path(__file__).resolve().parents[1]
    ini_path = backend_dir / "alembic.ini"
    with tempfile.TemporaryDirectory() as tmpdir:
        db_url = f"sqlite:///{os.path.join(tmpdir, 'mig_test.db')}"
        cfg = Config(str(ini_path))
        cfg.set_main_option("script_location", str(backend_dir / "alembic"))
        cfg.set_main_option("sqlalchemy.url", db_url)

        command.upgrade(cfg, "head")
        command.downgrade(cfg, "-1")
        command.upgrade(cfg, "head")


def test_infra_manifests_only_used_services_and_no_hardcoded_secrets():
    repo_root = Path(__file__).resolve().parents[3]
    compose_text = (repo_root / "docker-compose.yml").read_text(encoding="utf-8")
    for unused in ("neo4j", "qdrant", "kafka", "aether_secure_pass", "docker-compose-local-secret"):
        assert unused not in compose_text

    assert (repo_root / "k8s" / "overlays" / "staging" / "kustomization.yaml").exists()
    assert (repo_root / "k8s" / "overlays" / "preview" / "kustomization.yaml").exists()
    assert (repo_root / "k8s" / "overlays" / "production" / "kustomization.yaml").exists()
    assert (repo_root / "k8s" / "migrate-job.yaml").exists()

    backend_k8s = (repo_root / "k8s" / "backend.yaml").read_text(encoding="utf-8")
    assert "HorizontalPodAutoscaler" in backend_k8s
    assert "PodDisruptionBudget" in backend_k8s
    assert "startupProbe" in backend_k8s
    assert "readinessProbe" in backend_k8s
    assert "livenessProbe" in backend_k8s
    assert "aether_secure_pass" not in backend_k8s
