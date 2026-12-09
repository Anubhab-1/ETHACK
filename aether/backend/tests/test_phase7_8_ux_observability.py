"""Phase 7 & 8 tests: non-401 session probe, trace ID propagation, observability dashboard, synthetic checks, and alerts."""
from __future__ import annotations

from app.api.auth import create_access_token, hash_password
from app.models import User


def _make_headers(db, email: str, role: str):
    user = User(
        email=email,
        name=f"{role.title()} Obs",
        role=role,
        password_hash=hash_password("StrongPass#2026!"),
        is_active=True,
        email_verified=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = create_access_token(user.email, user.role, user.name, user_id=user.id)
    return {"Authorization": f"Bearer {token}"}


def test_session_probe_returns_200_without_401_when_unauthenticated(client):
    res = client.get("/api/auth/session")
    assert res.status_code == 200
    body = res.json()
    assert body["authenticated"] is False
    assert body["user"] is None


def test_trace_id_propagation_headers(client):
    custom_trace = "trace-phase8-test-001"
    res = client.get("/api/health", headers={"X-Request-ID": custom_trace})
    assert res.status_code == 200
    assert res.headers.get("X-Request-ID") == custom_trace
    assert res.headers.get("X-Trace-ID") == custom_trace


def test_observability_endpoints_and_synthetic_checks(client, db):
    cit_headers = _make_headers(db, "cit_obs@example.com", "citizen")
    comm_headers = _make_headers(db, "comm_obs@example.com", "commissioner")

    assert client.get("/api/observability/summary", headers=cit_headers).status_code == 403

    synth = client.post("/api/observability/synthetic-check", headers=comm_headers)
    assert synth.status_code == 200
    assert synth.json()["overall_ok"] is True

    summary = client.get("/api/observability/summary", headers=comm_headers)
    assert summary.status_code == 200
    body = summary.json()
    assert "api_metrics" in body
    assert "ingestion_freshness" in body
    assert "data_completeness" in body
    assert "model_drift" in body
    assert len(body["synthetic_transactions"]) >= 1

    alert_components = {a["component"] for a in body["alerts"]}
    assert {"postgresql", "redis", "waqi", "weather", "disk"}.issubset(alert_components)
