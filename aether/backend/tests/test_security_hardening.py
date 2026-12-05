"""Security hardening verification tests."""

from __future__ import annotations

import hashlib
import pytest
from pydantic import ValidationError

from app.api.auth import create_access_token
from app.config import Settings
from app.models import User


def test_production_rejects_default_or_empty_secrets(monkeypatch):
    monkeypatch.delenv("AETHER_JWT_SECRET", raising=False)
    with pytest.raises(ValidationError):
        Settings(
            app_env="production",
            admin_key="supersecretkey",
            openai_api_key="sk-real-key",
            jwt_secret="strong-jwt-secret",
            redis_url="redis://localhost:6379/0",
        )


def test_auth_required_by_default_on_protected_routes(client, seeded_db, monkeypatch):
    monkeypatch.delenv("AETHER_AUTH_REQUIRED", raising=False)
    res = client.post(
        "/api/enforcement/approve-decree",
        json={
            "ward_id": 1,
            "city": "Kolkata",
            "action_text": "Test",
            "target_type": "Traffic",
            "priority_score": 50.0,
        },
    )
    assert res.status_code == 401


def test_register_enforces_min_password_length_10(client, seeded_db):
    res = client.post(
        "/api/auth/register",
        json={"name": "Short Pass", "email": "short@aether.cv", "password": "short"},
    )
    assert res.status_code == 422


def test_legacy_sha256_hash_rejected_with_reset_required(client, seeded_db):
    legacy_hash = hashlib.sha256(b"oldpassword123").hexdigest()
    seeded_db.add(
        User(
            email="legacy@aether.cv",
            name="Legacy User",
            role="citizen",
            password_hash=legacy_hash,
            is_active=True,
        )
    )
    seeded_db.commit()

    res = client.post(
        "/api/auth/login",
        json={"email": "legacy@aether.cv", "password": "oldpassword123"},
    )
    assert res.status_code == 401
    assert "reset required" in res.json()["detail"].lower()


def test_login_lockout_after_5_failed_attempts(client, seeded_db):
    for _ in range(5):
        client.post(
            "/api/auth/login",
            json={"email": "nobody@aether.cv", "password": "wrongpassword123"},
        )
    locked_res = client.post(
        "/api/auth/login",
        json={"email": "nobody@aether.cv", "password": "wrongpassword123"},
    )
    assert locked_res.status_code == 429


def test_logout_revokes_jti_denylist(client, seeded_db):
    token = create_access_token("comm@aether.cv", "commissioner", "Commissioner")
    headers = {"Authorization": f"Bearer {token}"}

    me_before = client.get("/api/auth/me", headers=headers)
    assert me_before.status_code == 200

    out = client.post("/api/auth/logout", headers=headers)
    assert out.status_code == 200

    me_after = client.get("/api/auth/me", headers=headers)
    assert me_after.status_code == 401
    assert me_after.json()["detail"] == "Invalid or expired token"


def test_security_and_cors_headers(client):
    res = client.get(
        "/api/health",
        headers={"Origin": "http://localhost:3000"},
    )
    assert res.status_code == 200
    assert res.headers.get("x-content-type-options") == "nosniff"
    assert res.headers.get("x-frame-options") == "DENY"
    assert res.headers.get("referrer-policy") == "strict-origin-when-cross-origin"
    assert res.headers.get("access-control-allow-origin") == "http://localhost:3000"
    assert res.headers.get("access-control-allow-credentials") is None
