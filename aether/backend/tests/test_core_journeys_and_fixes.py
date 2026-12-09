"""Core product journey E2E tests (cookie+CSRF) and regression tests for WS, encoding, freshness, and Redis."""
from __future__ import annotations

import io
import json
import struct
from datetime import datetime, timedelta, timezone

from app.api.auth import hash_password
from app.models import EnforcementAction, Reading, Station, User


def test_core_product_journeys_cookie_e2e(client, db):
    # 1. Signup & Login (cookie + CSRF)
    signup_res = client.post(
        "/api/auth/signup",
        json={"name": "Journey Citizen", "email": "journey_cit@example.com", "password": "StrongPass#2026!"},
    )
    assert signup_res.status_code == 201
    cit_csrf = signup_res.cookies.get("aether_csrf")
    assert cit_csrf
    assert signup_res.cookies.get("aether_session")

    # 2. Evidence upload (cookie + CSRF)
    exif_payload = b"Exif\x00\x00GPS_STRIP_ME"
    app1 = b"\xff\xe1" + struct.pack(">H", len(exif_payload) + 2) + exif_payload
    jpeg = b"\xff\xd8" + app1 + b"\xff\xda\x00\x08\x01\x01\x00\x00?\x00\xd2\xcf\x20\xff\xd9"
    up_res = client.post(
        "/api/reports/upload-photo",
        files={"file": ("smoke.jpg", io.BytesIO(jpeg), "image/jpeg")},
        headers={"X-CSRF-Token": cit_csrf},
    )
    assert up_res.status_code == 200
    assert up_res.json()["exif_stripped"] is True
    photo_url = up_res.json()["photo_url"]

    # 3. Citizen report submission & upvote
    rep_res = client.post(
        "/api/reports",
        json={
            "ward_id": 1,
            "city": "Kolkata",
            "reporter_name": "Journey Citizen",
            "report_type": "garbage_burning",
            "description": "Smoke plume near Park Street",
            "severity": "high",
            "lat": 22.55,
            "lon": 88.35,
            "photo_url": photo_url,
        },
        headers={"X-CSRF-Token": cit_csrf},
    )
    assert rep_res.status_code in (200, 201), rep_res.text
    report_id = rep_res.json()["id"]

    upv_res = client.post(
        f"/api/reports/{report_id}/upvote",
        headers={"X-CSRF-Token": cit_csrf},
    )
    assert upv_res.status_code == 200
    assert upv_res.json()["upvote_count"] >= 1

    # 4. Citizen alert signup
    sub_res = client.post(
        "/api/citizen/subscribe",
        json={
            "city": "Kolkata",
            "ward_id": 1,
            "email": "journey_cit@example.com",
            "language": "en",
            "notify_level": "poor",
        },
        headers={"X-CSRF-Token": cit_csrf},
    )
    assert sub_res.status_code == 200

    # 5. Officer login -> Enforcement lifecycle + Inspector route generation
    officer = User(
        email="journey_officer@example.com",
        name="Journey Officer",
        role="field_officer",
        password_hash=hash_password("OfficerPass#2026!"),
        is_active=True,
        email_verified=True,
    )
    db.add(officer)
    db.commit()

    login_res = client.post(
        "/api/auth/login",
        json={"email": "journey_officer@example.com", "password": "OfficerPass#2026!"},
    )
    assert login_res.status_code == 200
    off_csrf = login_res.cookies.get("aether_csrf")

    action = EnforcementAction(
        ward_id=1,
        city="Kolkata",
        priority_score=88,
        action_text="Deploy mist cannon",
        target_type="traffic",
        status="open",
    )
    db.add(action)
    db.commit()
    db.refresh(action)

    dep_res = client.post(
        f"/api/enforcement/{action.id}/action",
        json={"status": "deployed"},
        headers={"X-CSRF-Token": off_csrf},
    )
    assert dep_res.status_code == 200
    assert dep_res.json()["status"] == "deployed"

    res_res = client.post(
        f"/api/enforcement/{action.id}/action",
        json={"status": "resolved"},
        headers={"X-CSRF-Token": off_csrf},
    )
    assert res_res.status_code == 200
    assert res_res.json()["status"] == "resolved"

    route_res = client.post(
        "/api/reports/inspector-routes",
        json={
            "locations": [
                {"lat": 22.55, "lon": 88.35, "id": 1, "priority": 1},
                {"lat": 22.58, "lon": 88.37, "id": 2, "priority": 2},
            ],
            "n_inspectors": 1,
            "time_budget_hours": 4.0,
        },
        headers={"X-CSRF-Token": off_csrf},
    )
    assert route_res.status_code == 200
    assert "routes" in route_res.json()


def test_delayed_and_expired_readings_not_classified_live(client, db):
    from app.api.aqi import clear_aqi_cache

    clear_aqi_cache()
    now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
    st = db.query(Station).filter(Station.city == "Kolkata").first()
    assert st is not None

    # Remove existing readings for this station and insert a 135-minute-old reading
    db.query(Reading).filter(Reading.station_id == st.id).delete()
    db.add(
        Reading(
            station_id=st.id,
            measured_at=now_naive - timedelta(minutes=135),
            aqi=165.0,
            category="Moderate",
            source="waqi",
        )
    )
    db.commit()
    clear_aqi_cache()

    res = client.get("/api/aqi/live?city=Kolkata")
    assert res.status_code == 200
    pt = next(p for p in res.json() if p["station_id"] == st.id)
    assert pt["stale"] is True
    assert pt["source_type"] == "stale"
    assert pt["quality"] == "stale"

    # Expired (>360m) reading hides AQI and marks unavailable/expired
    db.query(Reading).filter(Reading.station_id == st.id).delete()
    db.add(
        Reading(
            station_id=st.id,
            measured_at=now_naive - timedelta(minutes=400),
            aqi=165.0,
            category="Moderate",
            source="waqi",
        )
    )
    db.commit()
    clear_aqi_cache()

    res2 = client.get("/api/aqi/live?city=Kolkata")
    pt2 = next(p for p in res2.json() if p["station_id"] == st.id)
    assert pt2["aqi"] is None
    assert pt2["source_type"] == "unavailable"
    assert pt2["quality"] == "expired"


def test_forecast_api_has_no_encoding_artifact(client):
    res = client.get("/api/forecast?city=Kolkata")
    assert res.status_code == 200
    raw = json.dumps(res.json(), ensure_ascii=False)
    assert "Â·" not in raw
    assert "\u00b7" not in raw
