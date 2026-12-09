"""Tests for tamper-evident audit trail, enforcement sign-off, and data provenance."""

from __future__ import annotations

from app.api.auth import create_access_token
from app.models import Ward


def test_audit_trail_and_decree_signoff(client, db):
    ward = db.query(Ward).filter(Ward.city == "Kolkata").first()
    assert ward is not None

    comm_token = create_access_token("comm@aether.gov.in", "commissioner", "Commissioner")
    citizen_token = create_access_token("user@example.com", "citizen", "Citizen")

    # Approve decree as commissioner
    res = client.post(
        "/api/enforcement/approve-decree",
        headers={"Authorization": f"Bearer {comm_token}"},
        json={
            "ward_id": ward.id,
            "city": "Kolkata",
            "priority_score": 88.5,
            "action_text": "Halt unpermitted brick kiln stack emissions",
            "target_type": "industrial",
        },
    )
    assert res.status_code == 200
    body = res.json()
    action_id = body["id"]
    assert body["signed_by"] == "comm@aether.gov.in"
    assert "Air" in (body["statutory_basis"] or "")

    # Transition status and verify audit event recorded
    res2 = client.post(
        f"/api/enforcement/{action_id}/action",
        headers={"Authorization": f"Bearer {comm_token}"},
        json={"status": "dispatched", "notes": "Crew dispatched"},
    )
    assert res2.status_code == 200

    # Citizen cannot read /api/audit
    res_forbidden = client.get(
        "/api/audit?city=Kolkata",
        headers={"Authorization": f"Bearer {citizen_token}"},
    )
    assert res_forbidden.status_code == 403

    # Commissioner sees verified hash-chained audit trail
    res_audit = client.get(
        "/api/audit?city=Kolkata",
        headers={"Authorization": f"Bearer {comm_token}"},
    )
    assert res_audit.status_code == 200
    audit_payload = res_audit.json()
    assert audit_payload["chain_verified"] is True
    assert audit_payload["count"] >= 2
    actions = [e["action"] for e in audit_payload["events"]]
    assert "enforcement.decree_approved" in actions
    assert "enforcement.status_changed" in actions

    # Printable notice requires official auth and includes signed_by and Audit Digest
    res_notice_unauth = client.get(f"/api/enforcement/{action_id}/notice/export")
    assert res_notice_unauth.status_code == 401

    res_notice = client.get(
        f"/api/enforcement/{action_id}/notice/export",
        headers={"Authorization": f"Bearer {comm_token}"},
    )
    assert res_notice.status_code == 200
    assert "comm@aether.gov.in" in res_notice.text
    assert "Audit Digest:" in res_notice.text


def test_provenance_metadata_on_aqi_and_forecast(client):
    aqi_res = client.get("/api/aqi/live?city=Kolkata")
    assert aqi_res.status_code == 200
    stations = aqi_res.json()
    assert len(stations) > 0
    assert "source_type" in stations[0]
    assert "stale" in stations[0]

    fc_res = client.get("/api/forecast?lat=22.5726&lon=88.3639&city=Kolkata&hours=24")
    assert fc_res.status_code == 200
    fc = fc_res.json()
    assert "provenance" in fc
    assert fc["provenance"]["source_type"] == "modelled"
    assert "data_completeness" in fc["provenance"]
