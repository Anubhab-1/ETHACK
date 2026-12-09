"""Phase A verification tests: cookie auth, CSRF, password policy, report ownership, soft delete, and upvotes."""

from __future__ import annotations

from datetime import datetime, timezone

from app.api.auth import hash_password
from app.models import AuditEvent, CitizenReport, User, Ward


def _seed_ward(db) -> Ward:
    ward = db.query(Ward).first()
    if ward:
        return ward
    ward = Ward(
        ward_no=201,
        name="Test Park Ward",
        city="Kolkata",
        lat=22.55,
        lon=88.35,
        population=50000,
        school_count=2,
        hospital_count=1,
        elderly_percentage=10.0,
        child_percentage=12.0,
        low_income_percentage=15.0,
        svi_index=0.4,
    )
    db.add(ward)
    db.commit()
    db.refresh(ward)
    return ward


def test_signup_login_logout_me_and_cookie_csrf(client, db):
    # Signup always sets role='citizen' even if a higher role is injected
    res = client.post(
        "/api/auth/signup",
        json={
            "name": "Resident One",
            "email": "  Resident.One@Example.COM ",
            "password": "my-unique-passphrase",
            "role": "commissioner",
        },
    )
    assert res.status_code == 201
    assert res.json()["role"] == "citizen"
    assert res.json()["email"] == "resident.one@example.com"
    assert "aether_session" in client.cookies
    assert "aether_csrf" in client.cookies

    # Duplicate email rejected
    dup = client.post(
        "/api/auth/signup",
        json={"name": "Dup", "email": "resident.one@example.com", "password": "another-good-password"},
    )
    assert dup.status_code == 409

    # /api/auth/me works via httpOnly cookie
    me = client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["email"] == "resident.one@example.com"
    assert me.json()["role"] == "citizen"

    # Cookie state-changing request without X-CSRF-Token fails with 403
    no_csrf = client.post("/api/auth/logout")
    assert no_csrf.status_code == 403

    # With X-CSRF-Token succeeds and clears session
    csrf = client.cookies.get("aether_csrf")
    out = client.post("/api/auth/logout", headers={"X-CSRF-Token": csrf})
    assert out.status_code == 200

    me_after = client.get("/api/auth/me")
    assert me_after.status_code == 401


def test_wrong_password_and_rate_limit_lockout(client, db):
    client.post(
        "/api/auth/signup",
        json={"name": "User Two", "email": "usertwo@example.com", "password": "valid-password-123"},
    )
    client.cookies.clear()

    for _ in range(5):
        bad = client.post(
            "/api/auth/login",
            json={"email": "usertwo@example.com", "password": "wrong-password-999"},
        )
        assert bad.status_code == 401
        assert bad.json()["detail"] == "Invalid email or password"

    locked = client.post(
        "/api/auth/login",
        json={"email": "usertwo@example.com", "password": "valid-password-123"},
    )
    assert locked.status_code == 429


def test_common_password_and_change_password(client, db):
    weak = client.post(
        "/api/auth/signup",
        json={"name": "Weak", "email": "weak@example.com", "password": "password123"},
    )
    assert weak.status_code == 422

    ok = client.post(
        "/api/auth/signup",
        json={"name": "Strong", "email": "strong@example.com", "password": "initial-strong-pass"},
    )
    assert ok.status_code == 201
    csrf = client.cookies.get("aether_csrf")

    chg = client.post(
        "/api/auth/change-password",
        json={"current_password": "initial-strong-pass", "new_password": "updated-strong-pass"},
        headers={"X-CSRF-Token": csrf},
    )
    assert chg.status_code == 200

    client.cookies.clear()
    old_login = client.post(
        "/api/auth/login",
        json={"email": "strong@example.com", "password": "initial-strong-pass"},
    )
    assert old_login.status_code == 401

    new_login = client.post(
        "/api/auth/login",
        json={"email": "strong@example.com", "password": "updated-strong-pass"},
    )
    assert new_login.status_code == 200


def test_citizen_cannot_reach_officer_endpoints(client, db):
    res = client.post(
        "/api/auth/signup",
        json={"name": "Citizen Only", "email": "citonly@example.com", "password": "citizen-secret-pass"},
    )
    assert res.status_code == 201
    csrf = client.cookies.get("aether_csrf")

    forbidden = client.post(
        "/api/enforcement/approve-decree",
        json={
            "ward_id": 1,
            "city": "Kolkata",
            "action_text": "Test",
            "target_type": "Traffic",
            "priority_score": 50.0,
        },
        headers={"X-CSRF-Token": csrf},
    )
    assert forbidden.status_code == 403


def test_reports_auth_ownership_soft_delete_and_single_upvote(client, db):
    ward = _seed_ward(db)

    # Unauthenticated POST & upvote rejected
    anon_post = client.post(
        "/api/reports",
        json={
            "ward_id": ward.id,
            "city": "Kolkata",
            "report_type": "garbage_burning",
            "description": "Smoke near market",
            "severity": "medium",
            "lat": 22.55,
            "lon": 88.35,
        },
    )
    assert anon_post.status_code == 401

    # User A creates report
    a_res = client.post(
        "/api/auth/signup",
        json={"name": "Owner A", "email": "ownera@example.com", "password": "owner-a-passphrase"},
    )
    a_token = a_res.json()["access_token"]
    a_hdr = {"Authorization": f"Bearer {a_token}"}

    created = client.post(
        "/api/reports",
        json={
            "ward_id": ward.id,
            "city": "Kolkata",
            "report_type": "garbage_burning",
            "description": "Smoke near market",
            "severity": "medium",
            "lat": 22.55,
            "lon": 88.35,
        },
        headers=a_hdr,
    )
    assert created.status_code == 200
    rep_id = created.json()["id"]

    # User B upvotes once (200), second upvote rejected (409), delete forbidden (403)
    b_res = client.post(
        "/api/auth/signup",
        json={"name": "User B", "email": "userb@example.com", "password": "user-b-passphrase"},
    )
    b_token = b_res.json()["access_token"]
    b_hdr = {"Authorization": f"Bearer {b_token}"}

    up1 = client.post(f"/api/reports/{rep_id}/upvote", headers=b_hdr)
    assert up1.status_code == 200
    assert up1.json()["upvote_count"] == 1
    assert up1.json()["user_has_upvoted"] is True

    up2 = client.post(f"/api/reports/{rep_id}/upvote", headers=b_hdr)
    assert up2.status_code == 409

    forbid_del = client.delete(f"/api/reports/{rep_id}", headers=b_hdr)
    assert forbid_del.status_code == 403

    # Owner A deletes own report -> soft delete + hidden from feed + AuditEvent
    own_del = client.delete(f"/api/reports/{rep_id}", headers=a_hdr)
    assert own_del.status_code == 200

    feed = client.get("/api/reports?city=Kolkata").json()
    assert all(r["id"] != rep_id for r in feed)
    assert client.get(f"/api/reports/{rep_id}").status_code == 404

    audit = (
        db.query(AuditEvent)
        .filter(AuditEvent.action == "report.deleted", AuditEvent.entity_id == str(rep_id))
        .first()
    )
    assert audit is not None

    # Legacy unowned report: citizen cannot delete, official (commissioner) can
    legacy = CitizenReport(
        ward_id=ward.id,
        city="Kolkata",
        reporter_name="Legacy",
        report_type="other",
        description="Old unowned report",
        severity="low",
        lat=22.55,
        lon=88.35,
        user_id=None,
        created_at=datetime.now(timezone.utc),
    )
    db.add(legacy)
    db.commit()
    db.refresh(legacy)

    assert client.delete(f"/api/reports/{legacy.id}", headers=b_hdr).status_code == 403

    db.add(
        User(
            email="comm@example.com",
            name="Commissioner",
            role="commissioner",
            password_hash=hash_password("commissioner-strong-pw"),
            is_active=True,
        )
    )
    db.commit()
    client.cookies.clear()
    c_login = client.post(
        "/api/auth/login",
        json={"email": "comm@example.com", "password": "commissioner-strong-pw"},
    )
    c_hdr = {"Authorization": f"Bearer {c_login.json()['access_token']}"}
    assert client.delete(f"/api/reports/{legacy.id}", headers=c_hdr).status_code == 200


def test_legacy_pbkdf2_upgraded_to_bcrypt_on_login(client, db):
    import hashlib
    import secrets
    from app.api.auth import _PBKDF2_ITERATIONS

    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", b"legacy-pbkdf2-pass", salt.encode("utf-8"), _PBKDF2_ITERATIONS)
    pbkdf2_hash = f"pbkdf2_sha256${salt}${dk.hex()}"

    user = User(
        email="pbkdf2user@example.com",
        name="PBKDF2 User",
        role="citizen",
        password_hash=pbkdf2_hash,
        is_active=True,
    )
    db.add(user)
    db.commit()

    res = client.post(
        "/api/auth/login",
        json={"email": "pbkdf2user@example.com", "password": "legacy-pbkdf2-pass"},
    )
    assert res.status_code == 200
    db.refresh(user)
    assert user.password_hash.startswith("bcrypt_sha256$$2b$")


def test_csrf_enforced_on_all_mutating_cookie_endpoints(client, db):
    ward = _seed_ward(db)
    client.post(
        "/api/auth/signup",
        json={"name": "CSRF User", "email": "csrfuser@example.com", "password": "csrf-strong-password"},
    )
    csrf = client.cookies.get("aether_csrf")
    rep = client.post(
        "/api/reports",
        json={
            "ward_id": ward.id,
            "city": "Kolkata",
            "report_type": "garbage_burning",
            "description": "CSRF test report",
            "severity": "medium",
            "lat": 22.55,
            "lon": 88.35,
        },
        headers={"X-CSRF-Token": csrf},
    )
    assert rep.status_code == 200
    rep_id = rep.json()["id"]

    mutating_calls = [
        ("POST", "/api/reports", {"ward_id": ward.id, "city": "Kolkata", "report_type": "other", "description": "x", "severity": "low", "lat": 22.5, "lon": 88.3}),
        ("POST", f"/api/reports/{rep_id}/upvote", None),
        ("DELETE", f"/api/reports/{rep_id}", None),
        ("POST", "/api/auth/change-password", {"current_password": "csrf-strong-password", "new_password": "csrf-strong-password-2"}),
        ("POST", "/api/auth/refresh", None),
        ("POST", "/api/auth/logout", None),
    ]
    for method, url, payload in mutating_calls:
        missing = client.request(method, url, json=payload)
        assert missing.status_code == 403, f"Expected 403 for missing CSRF on {method} {url}"
        mismatch = client.request(method, url, json=payload, headers={"X-CSRF-Token": "wrong-token"})
        assert mismatch.status_code == 403, f"Expected 403 for mismatched CSRF on {method} {url}"


def test_refresh_rejected_after_logout_and_change_password_invalidates_other_sessions(client, db):
    import time

    client.post(
        "/api/auth/signup",
        json={"name": "Session User", "email": "sessuser@example.com", "password": "session-strong-pass"},
    )
    refresh_cookie_1 = client.cookies.get("aether_refresh")
    csrf_1 = client.cookies.get("aether_csrf")

    # Logout revokes refresh token
    assert client.post("/api/auth/logout", headers={"X-CSRF-Token": csrf_1}).status_code == 200
    client.cookies.set("aether_refresh", refresh_cookie_1)
    client.cookies.set("aether_csrf", csrf_1)
    assert client.post("/api/auth/refresh", headers={"X-CSRF-Token": csrf_1}).status_code == 401

    # Login two separate sessions, change password on session B -> session A access token rejected
    client.cookies.clear()
    s1 = client.post("/api/auth/login", json={"email": "sessuser@example.com", "password": "session-strong-pass"})
    token_s1 = s1.json()["access_token"]
    time.sleep(1.1)
    s2 = client.post("/api/auth/login", json={"email": "sessuser@example.com", "password": "session-strong-pass"})
    assert s2.status_code == 200
    csrf_2 = client.cookies.get("aether_csrf")

    chg = client.post(
        "/api/auth/change-password",
        json={"current_password": "session-strong-pass", "new_password": "session-updated-pass"},
        headers={"X-CSRF-Token": csrf_2},
    )
    assert chg.status_code == 200
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {token_s1}"}).status_code == 401


def test_jwt_alg_pinned_and_db_role_is_active_checked_per_request(client, db):
    import base64
    import json
    import jwt as pyjwt
    from app.api.auth import _get_jwt_secret

    # alg=none rejected
    header_b64 = base64.urlsafe_b64encode(b'{"alg":"none","typ":"JWT"}').decode().rstrip("=")
    body_b64 = base64.urlsafe_b64encode(b'{"sub":"nobody@example.com","role":"commissioner"}').decode().rstrip("=")
    none_tok = f"{header_b64}.{body_b64}."
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {none_tok}"}).status_code == 401

    # HS512 rejected
    hs512_tok = pyjwt.encode({"sub": "nobody@example.com", "role": "commissioner", "iss": "aether"}, _get_jwt_secret(), algorithm="HS512")
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {hs512_tok}"}).status_code == 401

    # Create official, login, demote in DB -> next request refused (403); deactivate -> 401
    user = User(
        email="demote@example.com",
        name="Demote Me",
        role="commissioner",
        password_hash=hash_password("demote-strong-password"),
        is_active=True,
    )
    db.add(user)
    db.commit()

    login_res = client.post("/api/auth/login", json={"email": "demote@example.com", "password": "demote-strong-password"})
    tok = login_res.json()["access_token"]
    hdr = {"Authorization": f"Bearer {tok}"}

    assert client.get("/api/audit", headers=hdr).status_code == 200

    # Demote to citizen in DB -> next request to commissioner endpoint immediately 403
    user.role = "citizen"
    db.commit()
    assert client.get("/api/audit", headers=hdr).status_code == 403

    # Deactivate in DB -> next /auth/me immediately 401
    user.is_active = False
    db.commit()
    assert client.get("/api/auth/me", headers=hdr).status_code == 401


def test_xff_proxy_ip_and_per_account_ip_lockout(client, db):
    client.post(
        "/api/auth/signup",
        json={"name": "Victim", "email": "victim@example.com", "password": "victim-strong-password"},
    )
    client.cookies.clear()

    # Attacker at 203.0.113.10 fails 5 times -> locked out at 203.0.113.10
    for _ in range(5):
        r = client.post(
            "/api/auth/login",
            json={"email": "victim@example.com", "password": "wrong-attacker-pass"},
            headers={"X-Forwarded-For": "203.0.113.10"},
        )
        assert r.status_code == 401

    locked = client.post(
        "/api/auth/login",
        json={"email": "victim@example.com", "password": "victim-strong-password"},
        headers={"X-Forwarded-For": "203.0.113.10"},
    )
    assert locked.status_code == 429

    # Real user from 198.51.100.77 is NOT locked out
    real_ok = client.post(
        "/api/auth/login",
        json={"email": "victim@example.com", "password": "victim-strong-password"},
        headers={"X-Forwarded-For": "198.51.100.77"},
    )
    assert real_ok.status_code == 200


def test_production_startup_validators_reject_insecure_config(monkeypatch):
    import pytest
    from pydantic import ValidationError
    from app.config import Settings

    base_kwargs = {
        "app_env": "production",
        "admin_key": "strong-admin-key-value",
        "openai_api_key": "sk-real-prod-key",
        "jwt_secret": "a-very-strong-32-plus-character-jwt-secret",
        "redis_url": "redis://localhost:6379/0",
        "allowed_origins": "https://aether.example.com",
    }

    # Wildcard CORS rejected
    with pytest.raises(ValidationError):
        Settings(**{**base_kwargs, "allowed_origins": "*"})

    # Weak JWT secret (<32 chars) rejected
    with pytest.raises(ValidationError):
        Settings(**{**base_kwargs, "jwt_secret": "short-secret"})

    # AETHER_COOKIE_SECURE=false rejected
    monkeypatch.setenv("AETHER_COOKIE_SECURE", "false")
    with pytest.raises(ValidationError):
        Settings(**base_kwargs)


def test_cli_reset_password_and_set_role(db):
    from app.api.auth import verify_password
    from app.scripts.reset_password import reset_user_password
    from app.scripts.set_role import set_user_role

    u = User(
        email="cliuser@example.com",
        name="CLI User",
        role="citizen",
        password_hash=hash_password("initial-cli-pass-123"),
        is_active=True,
    )
    db.add(u)
    db.commit()

    set_user_role("cliuser@example.com", "commissioner", db)
    db.refresh(u)
    assert u.role == "commissioner"

    reset_user_password("cliuser@example.com", "updated-cli-pass-456", db)
    db.refresh(u)
    assert verify_password("updated-cli-pass-456", u.password_hash)


def test_cookie_officer_actions_and_csrf_end_to_end(client, db):
    """Cookie-signed-in commissioner can perform every officer action when sending X-CSRF-Token."""
    from app.api.auth import hash_password
    from app.models import Ward

    ward = db.query(Ward).filter(Ward.city == "Kolkata").first()
    assert ward is not None

    comm = User(
        email="cookie_comm@aether.gov.in",
        name="Cookie Commissioner",
        role="commissioner",
        password_hash=hash_password("StrongCommPass123!"),
        is_active=True,
    )
    db.add(comm)
    db.commit()

    # Clear cookies so we test pure cookie auth without any Authorization header
    login_res = client.post(
        "/api/auth/login",
        json={"email": "cookie_comm@aether.gov.in", "password": "StrongCommPass123!"},
    )
    assert login_res.status_code == 200
    csrf = client.cookies.get("aether_csrf")
    assert csrf

    # 1. approve-decree via cookie + CSRF
    decree_res = client.post(
        "/api/enforcement/approve-decree",
        headers={"X-CSRF-Token": csrf},
        json={
            "ward_id": ward.id,
            "city": "Kolkata",
            "priority_score": 82.0,
            "action_text": "Cookie-auth abatement decree",
            "target_type": "industrial",
        },
    )
    assert decree_res.status_code == 200
    action_id = decree_res.json()["id"]

    # 2. broadcast via cookie + CSRF
    b_res = client.post(
        f"/api/enforcement/{action_id}/broadcast",
        headers={"X-CSRF-Token": csrf},
    )
    assert b_res.status_code == 200

    # 3. alert/confirm via cookie + CSRF
    c_res = client.post(
        f"/api/enforcement/{action_id}/alert/confirm",
        headers={"X-CSRF-Token": csrf},
    )
    assert c_res.status_code == 200

    # 4. recompute via cookie + CSRF
    r_res = client.post(
        "/api/enforcement/recompute?city=Kolkata",
        headers={"X-CSRF-Token": csrf},
    )
    assert r_res.status_code == 202

    # 5. upload-photo via cookie + CSRF (minimal valid 1x1 PNG)
    png_bytes = (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
        b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc```\x00\x00"
        b"\x00\x04\x00\x01\xf6\x178U\x00\x00\x00\x00IEND\xaeB`\x82"
    )
    up_res = client.post(
        "/api/reports/upload-photo",
        headers={"X-CSRF-Token": csrf},
        files={"file": ("evidence.png", png_bytes, "image/png")},
    )
    assert up_res.status_code == 200
    assert up_res.json()["photo_url"].startswith("/uploads/reports/")

    # 6. enforcement/notifications and notice/export via cookie
    notif_res = client.get("/api/enforcement/notifications?city=Kolkata")
    assert notif_res.status_code == 200
    notice_res = client.get(f"/api/enforcement/{action_id}/notice/export")
    assert notice_res.status_code == 200


def test_pii_and_expensive_endpoints_require_auth(client):
    """Previously open PII/expensive endpoints must reject unauthenticated callers."""
    assert client.get("/api/citizen/subscriptions?city=Kolkata").status_code == 401
    assert client.post(
        "/api/citizen/subscribe",
        json={"city": "Kolkata", "ward_id": 1, "phone_number": "+919999999999"},
    ).status_code == 401
    assert client.post("/api/forecast/train?city=Kolkata").status_code == 401
    assert client.post("/api/agents/simulation?ward_id=1").status_code == 401
    assert client.post("/api/agents/tools/invoke?tool_name=get_ward_aqi&ward_id=1").status_code == 401
    assert client.post(
        "/api/reports/inspector-routes",
        json={"locations": [{"id": 1, "lat": 22.5, "lon": 88.3, "priority": 1.0}], "n_inspectors": 1, "time_budget_hours": 4.0},
    ).status_code == 401
    assert client.post(
        "/api/reports/legal-query",
        json={"question": "Air Act penalty?", "limit": 3},
    ).status_code == 401
    assert client.get("/api/enforcement/notifications?city=Kolkata").status_code == 401
    assert client.get("/api/enforcement/1/notice/export").status_code == 401


def test_models_endpoint_never_leaks_absolute_paths(client, tmp_path, monkeypatch):
    """GET /api/models must omit absolute server paths."""
    from app.api import forecast_models

    (tmp_path / "kolkata_24h.json").write_text("{}", encoding="utf-8")
    (tmp_path / "kolkata_24h.metrics.json").write_text(
        '{"status": "trained", "model_file": "/srv/secret/app/models/kolkata_24h.json"}',
        encoding="utf-8",
    )
    monkeypatch.setattr(forecast_models, "MODEL_DIR", tmp_path)

    res = client.get("/api/models")
    assert res.status_code == 200
    items = res.json()["models"]
    assert len(items) >= 1
    assert all("path" not in item for item in items)
    model_item = next(i for i in items if i["filename"] == "kolkata_24h.json")
    assert model_item["metrics"]["model_file"] == "kolkata_24h.json"


def test_long_128_char_password_no_bcrypt_72_byte_truncation(client):
    """Passwords > 72 bytes (up to 128 chars) work and do not collide on first 72 bytes."""
    p1 = "A" * 72 + "_tail_alpha_123456"
    p2 = "A" * 72 + "_tail_bravo_123456"
    res = client.post(
        "/api/auth/signup",
        json={"email": "longpw@aether.cv", "password": p1, "name": "Long PW"},
    )
    assert res.status_code == 201
    assert client.post("/api/auth/login", json={"email": "longpw@aether.cv", "password": p1}).status_code == 200
    assert client.post("/api/auth/login", json={"email": "longpw@aether.cv", "password": p2}).status_code == 401


def test_trusted_proxy_cidr_resolution(monkeypatch):
    """get_client_ip trusts X-Forwarded-For from CIDR ranges in AETHER_TRUSTED_PROXIES."""
    from types import SimpleNamespace
    from app.api.auth import get_client_ip

    monkeypatch.setenv("AETHER_TRUSTED_PROXIES", "10.0.0.0/8,127.0.0.1")
    req = SimpleNamespace(
        client=SimpleNamespace(host="10.24.8.15"),
        headers={"x-forwarded-for": "203.0.113.9, 10.24.8.15"},
    )
    assert get_client_ip(req) == "203.0.113.9"


def test_websocket_cookie_and_origin_validation(client, db):
    """WebSocket /api/ws/live accepts aether_session cookie with allowed Origin and rejects unauthenticated/evil Origin."""
    import pytest
    from starlette.websockets import WebSocketDisconnect
    from app.api.auth import hash_password

    u = User(
        email="ws_user@aether.cv",
        name="WS User",
        role="citizen",
        password_hash=hash_password("WsStrongPass123!"),
        is_active=True,
    )
    db.add(u)
    db.commit()

    # Unauthenticated WS should fail
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/api/ws/live?city=Kolkata"):
            pass

    # Login via cookie
    assert client.post("/api/auth/login", json={"email": "ws_user@aether.cv", "password": "WsStrongPass123!"}).status_code == 200

    # Evil origin rejected even with cookie
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/api/ws/live?city=Kolkata", headers={"Origin": "https://evil.example"}):
            pass

    # Allowed origin with cookie succeeds
    with client.websocket_connect("/api/ws/live?city=Kolkata", headers={"Origin": "http://localhost:3000"}) as ws:
        ws.send_json({"type": "subscribe", "city": "Delhi"})
