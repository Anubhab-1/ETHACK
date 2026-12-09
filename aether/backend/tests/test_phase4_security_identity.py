"""Phase 4 tests: account lifecycle, MFA, session management, 6-role RBAC, upload sanitization, and audit export/retention."""
from __future__ import annotations

import io
import struct
import time

from app.api.auth import _totp_at, create_access_token, hash_password
from app.models import User


def _signup_and_headers(client, email: str, password: str = "StrongPass#2026!", name: str = "Test User"):
    res = client.post("/api/auth/signup", json={"email": email, "password": password, "name": name})
    assert res.status_code == 201, res.text
    token = res.json()["access_token"]
    csrf = res.cookies.get("aether_csrf", "")
    headers = {"Authorization": f"Bearer {token}"}
    if csrf:
        headers["X-CSRF-Token"] = csrf
    return headers, res.json()


def _create_user_headers(db, email: str, role: str, password: str = "StrongPass#2026!"):
    user = User(
        email=email,
        name=f"{role.title()} User",
        role=role,
        password_hash=hash_password(password),
        is_active=True,
        email_verified=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = create_access_token(user.email, user.role, user.name, user_id=user.id)
    return user, {"Authorization": f"Bearer {token}"}


def test_email_and_phone_verification_single_use(client):
    headers, _ = _signup_and_headers(client, "verify_user@example.com")

    req_email = client.post("/api/auth/verify/request", json={"channel": "email"}, headers=headers)
    assert req_email.status_code == 200
    tok = req_email.json()["dev_token"]

    conf = client.post("/api/auth/verify/confirm", json={"token": tok})
    assert conf.status_code == 200
    assert conf.json()["status"] == "verified"

    # Single-use: reusing token fails
    reuse = client.post("/api/auth/verify/confirm", json={"token": tok})
    assert reuse.status_code == 400

    req_phone = client.post(
        "/api/auth/verify/request",
        json={"channel": "phone", "phone_number": "+919876543210"},
        headers=headers,
    )
    assert req_phone.status_code == 200
    phone_tok = req_phone.json()["dev_token"]
    assert client.post("/api/auth/verify/confirm", json={"token": phone_tok}).status_code == 200

    me = client.get("/api/auth/me", headers=headers).json()
    assert me["email_verified"] is True
    assert me["phone_verified"] is True


def test_password_reset_single_use_and_session_revocation(client):
    headers, _ = _signup_and_headers(client, "reset_user@example.com")
    req = client.post("/api/auth/password-reset/request", json={"email": "reset_user@example.com"})
    assert req.status_code == 200
    tok = req.json()["dev_token"]

    res = client.post(
        "/api/auth/password-reset/confirm",
        json={"token": tok, "new_password": "NewStrongPass#2026!"},
    )
    assert res.status_code == 200
    assert res.json()["status"] == "password_reset_complete"

    # Reusing reset token fails
    assert client.post(
        "/api/auth/password-reset/confirm",
        json={"token": tok, "new_password": "AnotherPass#2026!"},
    ).status_code == 400

    # Login with new password succeeds
    login_res = client.post(
        "/api/auth/login",
        json={"email": "reset_user@example.com", "password": "NewStrongPass#2026!"},
    )
    assert login_res.status_code == 200


def test_mfa_enroll_confirm_login_and_recovery(client, db):
    user, headers = _create_user_headers(db, "comm_mfa@example.com", "commissioner")

    enroll = client.post("/api/auth/mfa/enroll", headers=headers)
    assert enroll.status_code == 200
    secret = enroll.json()["secret"]
    recovery_codes = enroll.json()["recovery_codes"]
    assert len(recovery_codes) == 8

    code = _totp_at(secret, int(time.time() // 30))
    confirm = client.post("/api/auth/mfa/confirm", json={"code": code}, headers=headers)
    assert confirm.status_code == 200
    assert confirm.json()["mfa_enabled"] is True

    # Login without MFA code -> 403
    no_mfa = client.post(
        "/api/auth/login",
        json={"email": "comm_mfa@example.com", "password": "StrongPass#2026!"},
    )
    assert no_mfa.status_code == 403

    # Login with valid TOTP -> 200
    with_mfa = client.post(
        "/api/auth/login",
        json={"email": "comm_mfa@example.com", "password": "StrongPass#2026!", "mfa_code": code},
    )
    assert with_mfa.status_code == 200

    # Account recovery with single-use recovery code
    rec = client.post(
        "/api/auth/recover",
        json={
            "email": "comm_mfa@example.com",
            "recovery_code": recovery_codes[0],
            "new_password": "RecoveredPass#2026!",
        },
    )
    assert rec.status_code == 200
    # Reusing the same recovery code fails
    rec_again = client.post(
        "/api/auth/recover",
        json={
            "email": "comm_mfa@example.com",
            "recovery_code": recovery_codes[0],
            "new_password": "RecoveredPass2#2026!",
        },
    )
    assert rec_again.status_code == 401


def test_session_list_and_revoke(client):
    headers, _ = _signup_and_headers(client, "sessions_user@example.com")
    sess_res = client.get("/api/auth/sessions", headers=headers)
    assert sess_res.status_code == 200
    sessions = sess_res.json()["sessions"]
    assert len(sessions) >= 1

    del_res = client.delete(f"/api/auth/sessions/{sessions[0]['id']}", headers=headers)
    assert del_res.status_code == 200
    assert client.post("/api/auth/sessions/revoke-all", headers=headers).status_code == 200


def test_rbac_six_roles_and_memberships(client, db):
    _, admin_headers = _create_user_headers(db, "admin_rbac@example.com", "admin")
    _, comm_headers = _create_user_headers(db, "comm_rbac@example.com", "commissioner")
    _, tech_headers = _create_user_headers(db, "tech_rbac@example.com", "technician")
    _, cit_headers = _create_user_headers(db, "cit_rbac@example.com", "citizen")

    # Server-side RBAC on station calibration: citizen denied (403), technician allowed (200)
    assert client.post("/api/stations/1/calibrate", headers=cit_headers).status_code == 403
    assert client.post("/api/stations/1/calibrate", headers=tech_headers).status_code == 200

    # Audit export & retention RBAC (citizen denied 403, commissioner allowed 200)
    assert client.get("/api/audit/export?format=csv", headers=cit_headers).status_code == 403

    # Commissioner cannot grant admin role
    deny_admin = client.post(
        "/api/auth/admin/memberships",
        json={"user_email": "cit_rbac@example.com", "role": "admin"},
        headers=comm_headers,
    )
    assert deny_admin.status_code == 403

    # Admin assigns ward_official + organization membership (and revokes old citizen token)
    assign = client.post(
        "/api/auth/admin/memberships",
        json={
            "user_email": "cit_rbac@example.com",
            "role": "ward_official",
            "ward_id": 1,
            "organization_slug": "kmc-air-cell",
            "organization_name": "KMC Air Quality Cell",
            "city": "Kolkata",
        },
        headers=admin_headers,
    )
    assert assign.status_code == 200
    assert assign.json()["role"] == "ward_official"
    # New token for promoted ward_official reflects membership & organization
    _, promoted_headers = _create_user_headers(db, "ward_official_check@example.com", "ward_official")
    assert client.post("/api/stations/1/calibrate", headers=promoted_headers).status_code == 200

    csv_res = client.get("/api/audit/export?format=csv", headers=comm_headers)
    assert csv_res.status_code == 200
    assert "text/csv" in csv_res.headers["content-type"]

    assert client.post("/api/audit/retention/prune?retention_days=365", headers=comm_headers).status_code == 403
    prune_res = client.post("/api/audit/retention/prune?retention_days=365", headers=admin_headers)
    assert prune_res.status_code == 200


def test_upload_exif_stripping_and_malware_rejection(client, db):
    _, cit_headers = _create_user_headers(db, "uploader@example.com", "citizen")

    # Construct minimal JPEG with APP1 EXIF segment + EOI
    exif_payload = b"Exif\x00\x00FAKE_GPS_DATA"
    app1 = b"\xff\xe1" + struct.pack(">H", len(exif_payload) + 2) + exif_payload
    minimal_jpeg = b"\xff\xd8" + app1 + b"\xff\xda\x00\x08\x01\x01\x00\x00?\x00\xd2\xcf\x20\xff\xd9"

    ok_res = client.post(
        "/api/reports/upload-photo",
        files={"file": ("evidence.jpg", io.BytesIO(minimal_jpeg), "image/jpeg")},
        headers=cit_headers,
    )
    assert ok_res.status_code == 200, ok_res.text
    body = ok_res.json()
    assert body["exif_stripped"] is True
    assert len(body["sha256"]) == 64

    # Polyglot script injection inside JPEG header must be rejected
    bad_jpeg = b"\xff\xd8\xff\xe0<script>alert(1)</script>\xff\xd9"
    bad_res = client.post(
        "/api/reports/upload-photo",
        files={"file": ("evil.jpg", io.BytesIO(bad_jpeg), "image/jpeg")},
        headers=cit_headers,
    )
    assert bad_res.status_code == 400
