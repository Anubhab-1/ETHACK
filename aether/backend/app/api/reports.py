"""AETHER — Citizen Incident Reporting endpoints."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.auth import get_current_user, get_optional_user, require_role
from app.database import get_db
from app.models import CitizenReport, EnforcementAction, ReportUpvote, User, Ward
from app.services.audit import record_audit_event
from app.schemas import (
    CitizenReportIn,
    CitizenReportOut,
    CitizenReportStatusUpdate,
    InspectorRoutesInput,
    LegalQueryInput,
)

router = APIRouter()

_ALLOWED_IMAGE_TYPES = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}
_MAX_UPLOAD_BYTES = 5 * 1024 * 1024


@router.post("/reports/upload-photo")
async def upload_report_photo(
    file: UploadFile = File(...),
    _user: dict = Depends(get_current_user),
):
    """Upload a citizen incident photo (JPEG/PNG/WebP, max 5 MB) and return its served URL."""
    ext = _ALLOWED_IMAGE_TYPES.get((file.content_type or "").lower())
    if not ext:
        raise HTTPException(
            status_code=400,
            detail="Unsupported image format. Please upload JPEG, PNG, or WebP.",
        )

    contents = await file.read(_MAX_UPLOAD_BYTES + 1)
    if len(contents) > _MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=413,
            detail="Image exceeds the 5 MB upload limit.",
        )

    from app.services.storage import sanitize_and_validate_image, store_report_image

    try:
        clean_contents, sha256_digest, exif_stripped = sanitize_and_validate_image(
            contents, file.content_type or "image/jpeg"
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    photo_url = store_report_image(
        contents=clean_contents,
        ext=ext,
        content_type=file.content_type or "image/jpeg",
    )
    return {
        "photo_url": photo_url,
        "size_bytes": len(clean_contents),
        "sha256": sha256_digest,
        "exif_stripped": exif_stripped,
    }


def _resolve_db_user(db: Session, user_claims: Optional[dict]) -> Optional[User]:
    if not user_claims:
        return None
    email = str(user_claims.get("sub", "")).strip().lower()
    if not email:
        return None
    return db.query(User).filter(User.email == email, User.is_active.is_(True)).first()


def _enrich_report_outputs(
    db: Session,
    rows: list[tuple[CitizenReport, Optional[str]]],
    city: str,
    upvoted_ids: set[int],
) -> List[CitizenReportOut]:
    """Batch-attach linked EnforcementAction status and verification flags to citizen reports."""
    if not rows:
        return []
    ward_ids = list({r.ward_id for r, _ in rows})
    actions = (
        db.query(EnforcementAction)
        .filter(
            EnforcementAction.city == city,
            EnforcementAction.ward_id.in_(ward_ids),
        )
        .order_by(EnforcementAction.created_at.desc())
        .all()
    )
    action_by_key: dict[tuple[int, str], EnforcementAction] = {}
    action_by_ward: dict[int, EnforcementAction] = {}
    for act in actions:
        key = (act.ward_id, (act.target_type or "").lower())
        action_by_key.setdefault(key, act)
        action_by_ward.setdefault(act.ward_id, act)

    out_list: List[CitizenReportOut] = []
    for report, ward_name in rows:
        out = CitizenReportOut.model_validate(report)
        out.ward_name = ward_name or f"Ward #{report.ward_id}"
        out.user_has_upvoted = report.id in upvoted_ids
        linked = action_by_key.get((report.ward_id, (report.report_type or "").lower())) or action_by_ward.get(report.ward_id)
        if linked:
            out.linked_action_id = linked.id
            out.linked_action_status = linked.status
            out.linked_action_text = linked.action_text
            out.resolved_at = linked.resolved_at
            if linked.status == "resolved" and out.status != "resolved":
                out.status = "resolved"
        out.is_verified = (
            out.status in ("verified", "resolved")
            or out.upvote_count >= 3
            or out.linked_action_id is not None
        )
        out_list.append(out)
    return out_list


@router.get("/reports", response_model=List[CitizenReportOut])
def get_reports(
    city: str = Query("Kolkata"),
    limit: int = Query(50, le=100),
    mine: bool = Query(False),
    user: Optional[dict] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """Retrieve non-deleted citizen reports for a given city."""
    db_user = _resolve_db_user(db, user)
    if mine and not db_user:
        raise HTTPException(status_code=401, detail="Authentication required")

    query = (
        db.query(CitizenReport, Ward.name.label("ward_name"))
        .outerjoin(Ward, CitizenReport.ward_id == Ward.id)
        .filter(CitizenReport.city == city, CitizenReport.deleted_at.is_(None))
    )
    if mine and db_user:
        query = query.filter(CitizenReport.user_id == db_user.id)

    results = query.order_by(CitizenReport.created_at.desc()).limit(limit).all()

    upvoted_ids: set[int] = set()
    if db_user and results:
        report_ids = [r.id for r, _ in results]
        upvoted_ids = {
            row[0]
            for row in db.query(ReportUpvote.report_id)
            .filter(ReportUpvote.user_id == db_user.id, ReportUpvote.report_id.in_(report_ids))
            .all()
        }

    return _enrich_report_outputs(db, results, city, upvoted_ids)


@router.post("/reports", response_model=CitizenReportOut)
def create_report(
    report_in: CitizenReportIn,
    user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Create a new citizen report (authenticated) and escalate if severity is high."""
    db_user = _resolve_db_user(db, user)
    if not db_user:
        raise HTTPException(status_code=401, detail="Authentication required")

    ward = db.query(Ward).filter(Ward.id == report_in.ward_id).first()
    if not ward:
        raise HTTPException(status_code=404, detail="Ward not found")

    if db_user.role == "citizen":
        from datetime import timedelta

        day_ago = datetime.now(timezone.utc) - timedelta(hours=24)
        recent_count = (
            db.query(CitizenReport)
            .filter(
                CitizenReport.user_id == db_user.id,
                CitizenReport.created_at >= day_ago,
                CitizenReport.deleted_at.is_(None),
            )
            .count()
        )
        if recent_count >= 10:
            raise HTTPException(
                status_code=429,
                detail="Daily citizen report limit reached (10 per 24 hours).",
            )

    new_report = CitizenReport(
        ward_id=report_in.ward_id,
        city=report_in.city,
        reporter_name=report_in.reporter_name or "Anonymous",
        report_type=report_in.report_type,
        description=report_in.description,
        severity=report_in.severity,
        lat=report_in.lat,
        lon=report_in.lon,
        status="pending",
        upvote_count=0,
        photo_url=report_in.photo_url,
        user_id=db_user.id,
        created_at=datetime.now(timezone.utc),
    )

    db.add(new_report)
    db.commit()
    db.refresh(new_report)

    # Escalation Logic: Auto-trigger municipal action immediately only for official-submitted reports;
    # citizen reports escalate upon community corroboration (5+ distinct user upvotes) or officer review.
    if db_user.role in ("commissioner", "field_officer") and report_in.severity.lower() in ("high", "critical"):
        # Check if an open enforcement action already exists for this ward and type
        existing = (
            db.query(EnforcementAction)
            .filter(
                EnforcementAction.ward_id == report_in.ward_id,
                EnforcementAction.target_type == report_in.report_type,
                EnforcementAction.status == "open",
            )
            .first()
        )

        if not existing:
            import random
            from datetime import timedelta

            detected_time = datetime.utcnow() - timedelta(minutes=random.randint(5, 15))
            action = EnforcementAction(
                ward_id=report_in.ward_id,
                city=report_in.city,
                priority_score=85.0,
                action_text=f"High-Severity Citizen Complaint: {report_in.report_type.replace('_', ' ').capitalize()} reported in {ward.name}. Details: {report_in.description[:60]}...",
                target_type=report_in.report_type,
                status="open",
                alerts_sent=0,
                alerts_confirmed=0,
                created_at=datetime.utcnow(),
                detected_at=detected_time,
            )
            db.add(action)
            db.commit()

    # Formulate output with ward name
    out = CitizenReportOut.model_validate(new_report)
    out.ward_name = ward.name
    return out


@router.get("/reports/{report_id}", response_model=CitizenReportOut)
def get_report_by_id(
    report_id: int,
    user: Optional[dict] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """Retrieve details and status for a specific non-deleted citizen report."""
    result = (
        db.query(CitizenReport, Ward.name.label("ward_name"))
        .outerjoin(Ward, CitizenReport.ward_id == Ward.id)
        .filter(CitizenReport.id == report_id, CitizenReport.deleted_at.is_(None))
        .first()
    )
    if not result:
        raise HTTPException(status_code=404, detail="Report not found")

    report, ward_name = result
    db_user = _resolve_db_user(db, user)
    upvoted = False
    if db_user:
        upvoted = (
            db.query(ReportUpvote)
            .filter(ReportUpvote.user_id == db_user.id, ReportUpvote.report_id == report.id)
            .first()
            is not None
        )

    out = _enrich_report_outputs(db, [(report, ward_name)], report.city, {report.id} if upvoted else set())[0]
    return out


def _notify_report_author(
    db: Session, report: CitizenReport, ward_name: str, new_status: str
) -> None:
    """Notify the citizen who filed the report when its status changes (verified/resolved)."""
    if not report.user_id or new_status not in ("verified", "resolved"):
        return
    author = db.query(User).filter(User.id == report.user_id, User.is_active.is_(True)).first()
    if not author:
        return
    from app.services.notifier import send_email_notification, send_sms_notification

    label = report.report_type.replace("_", " ").title()
    status_label = "Verified & Escalated to Inspectors" if new_status == "verified" else "Resolved by Municipal Team"
    subject = f"AETHER Incident Update · Report #{report.id} {new_status.title()} ({ward_name})"
    body = (
        f"Your pollution incident report in {ward_name}, {report.city} has been updated.\n"
        f"Report #{report.id}: {label}\n"
        f"New Status: {status_label}\n"
        f"Open /citizen to track full resolution details."
    )
    if author.email:
        send_email_notification(subject=subject, body=body, to_email=author.email)
    if author.phone_number:
        send_sms_notification(
            f"AETHER Update: Your report #{report.id} ({label} in {ward_name}) is now {new_status.upper()}.",
            to_number=author.phone_number,
        )


@router.patch("/reports/{report_id}/status", response_model=CitizenReportOut)
def update_report_status(
    report_id: int,
    payload: CitizenReportStatusUpdate,
    user: dict = Depends(require_role("field_officer", "commissioner", "admin")),
    db: Session = Depends(get_db),
):
    """Allow municipal officials to verify or resolve a citizen incident report."""
    db_user = _resolve_db_user(db, user)
    report = (
        db.query(CitizenReport)
        .filter(CitizenReport.id == report_id, CitizenReport.deleted_at.is_(None))
        .first()
    )
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")

    report.status = payload.status
    ward = db.query(Ward).filter(Ward.id == report.ward_id).first()
    ward_name = ward.name if ward else f"Ward #{report.ward_id}"
    record_audit_event(
        db,
        actor_username=db_user.email if db_user else str(user.get("sub", "official")),
        actor_role=db_user.role if db_user else str(user.get("role", "field_officer")),
        action=f"report.{payload.status}",
        entity_type="citizen_report",
        entity_id=report.id,
        city=report.city,
        details={"status": payload.status, "ward_id": report.ward_id},
        commit=False,
    )
    db.commit()
    db.refresh(report)
    _notify_report_author(db, report, ward_name, payload.status)
    return _enrich_report_outputs(db, [(report, ward.name if ward else None)], report.city, set())[0]


@router.delete("/reports/{report_id}")
def delete_report(
    report_id: int,
    user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Soft-delete a citizen report (owner or official; legacy unowned reports by officials only)."""
    db_user = _resolve_db_user(db, user)
    if not db_user:
        raise HTTPException(status_code=401, detail="Authentication required")

    report = (
        db.query(CitizenReport)
        .filter(CitizenReport.id == report_id, CitizenReport.deleted_at.is_(None))
        .first()
    )
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")

    is_official = db_user.role in ("commissioner", "field_officer")
    if report.user_id is None:
        if not is_official:
            raise HTTPException(status_code=403, detail="Only officials can delete legacy reports.")
    elif report.user_id != db_user.id and not is_official:
        raise HTTPException(status_code=403, detail="You do not have permission to delete this report.")

    report.deleted_at = datetime.now(timezone.utc)
    report.deleted_by = db_user.id
    record_audit_event(
        db,
        actor_username=db_user.email,
        actor_role=db_user.role,
        action="report.deleted",
        entity_type="citizen_report",
        entity_id=report.id,
        city=report.city,
        details={"had_owner": report.user_id is not None, "owner_id": report.user_id},
        commit=False,
    )
    db.commit()
    return {"status": "deleted", "id": report.id}


@router.post("/reports/{report_id}/upvote", response_model=CitizenReportOut)
def upvote_report(
    report_id: int,
    user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Upvote a citizen report (one per authenticated user) and auto-escalate at 5 upvotes."""
    db_user = _resolve_db_user(db, user)
    if not db_user:
        raise HTTPException(status_code=401, detail="Authentication required")

    report = (
        db.query(CitizenReport)
        .filter(CitizenReport.id == report_id, CitizenReport.deleted_at.is_(None))
        .first()
    )
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")

    existing_vote = (
        db.query(ReportUpvote)
        .filter(ReportUpvote.user_id == db_user.id, ReportUpvote.report_id == report.id)
        .first()
    )
    if existing_vote:
        raise HTTPException(status_code=409, detail="You have already upvoted this report.")

    try:
        db.add(ReportUpvote(user_id=db_user.id, report_id=report.id))
        report.upvote_count += 1
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="You have already upvoted this report.")

    # Check if report has crossed verification threshold (5 upvotes)
    if report.upvote_count >= 5 and report.status == "pending":
        report.status = "verified"

        ward = db.query(Ward).filter(Ward.id == report.ward_id).first()
        ward_name = ward.name if ward else f"Ward #{report.ward_id}"

        # Escalate to enforcement queue
        existing = (
            db.query(EnforcementAction)
            .filter(
                EnforcementAction.ward_id == report.ward_id,
                EnforcementAction.target_type == report.report_type,
                EnforcementAction.status == "open",
            )
            .first()
        )

        if existing:
            # Boost priority
            existing.priority_score = min(100.0, existing.priority_score + 15.0)
            existing.action_text = f"Verified Community Incident (5+ upvotes): {report.report_type.replace('_', ' ').capitalize()} in {ward_name}. Boosted priority score."
        else:
            import random
            from datetime import timedelta

            detected_time = datetime.utcnow() - timedelta(minutes=random.randint(5, 15))
            action = EnforcementAction(
                ward_id=report.ward_id,
                city=report.city,
                priority_score=70.0,
                action_text=f"Verified Community Incident (5+ upvotes): {report.report_type.replace('_', ' ').capitalize()} in {ward_name}.",
                target_type=report.report_type,
                status="open",
                alerts_sent=0,
                alerts_confirmed=0,
                created_at=datetime.utcnow(),
                detected_at=detected_time,
            )
            db.add(action)

    db.commit()
    db.refresh(report)

    # Get ward name
    ward = db.query(Ward).filter(Ward.id == report.ward_id).first()
    ward_name = ward.name if ward else f"Ward #{report.ward_id}"
    if report.upvote_count >= 5 and report.status == "verified":
        _notify_report_author(db, report, ward_name, "verified")
    out = CitizenReportOut.model_validate(report)
    out.ward_name = ward_name
    out.user_has_upvoted = True
    return out


@router.get("/reports/evidence-package/{industry_id}")
def get_evidence_package(
    industry_id: str,
    violation_type: str = "cpcb_norm_violation",
    db: Session = Depends(get_db),
):
    """Generate an automated legal evidence package for an industrial site violation."""
    from app.services.evidence_generator import generate_evidence_package

    return generate_evidence_package(industry_id, violation_type, db)


@router.post("/reports/inspector-routes")
def post_inspector_routes(
    payload: InspectorRoutesInput,
    _user: dict = Depends(require_role("commissioner", "field_officer", "ward_official", "admin")),
):
    """
    Optimize routing for inspector dispatch using Google OR-Tools VRP.
    Payload takes: locations (list of dict with lat, lon, id, priority),
    n_inspectors (int), and time_budget_hours (float).
    """
    from app.services.route_optimizer import optimize_inspector_routes

    locations = [loc.model_dump() for loc in payload.locations]
    return optimize_inspector_routes(
        locations, payload.n_inspectors, payload.time_budget_hours
    )


@router.post("/reports/legal-query")
def post_legal_query(
    payload: LegalQueryInput,
    db: Session = Depends(get_db),
    _user: dict = Depends(get_current_user),
):
    """Query regulatory frameworks (Air Act, CPCB, NGT) using TF-IDF RAG."""
    from app.services.rag_legal import query_legal

    return query_legal(payload.question, db, limit=payload.limit)


@router.get("/reports/violation-risk")
def get_violation_risk(city: str = Query("Kolkata"), db: Session = Depends(get_db)):
    """Ranks wards by environmental violation risk using XGBoost & SHAP."""
    from app.services.risk_scorer import predict_violation_risk

    return predict_violation_risk(city, db)
