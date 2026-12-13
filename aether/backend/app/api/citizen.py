"""
AETHER — Citizen Alert Subscriptions Router
Allows residents to subscribe to ward-specific air quality alerts.
"""

from __future__ import annotations

import logging
from typing import List

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.api.auth import get_current_user, require_role
from app.database import get_db
from app.models import CitizenAlertSubscription, Ward
from app.schemas import CitizenSubscriptionIn, CitizenSubscriptionOut

logger = logging.getLogger(__name__)
router = APIRouter()


@router.post("/citizen/subscribe", response_model=CitizenSubscriptionOut)
def subscribe_citizen(
    payload: CitizenSubscriptionIn,
    db: Session = Depends(get_db),
    _user: dict = Depends(get_current_user),
):
    """Create a new citizen alert subscription for a ward."""
    # Verify ward exists
    ward = db.query(Ward).filter(Ward.id == payload.ward_id).first()
    if not ward:
        raise HTTPException(status_code=404, detail="Ward not found")

    from sqlalchemy import false as sa_false

    # Check if subscription already exists for this number/email and ward
    existing = (
        db.query(CitizenAlertSubscription)
        .filter(
            CitizenAlertSubscription.ward_id == payload.ward_id,
            (CitizenAlertSubscription.phone_number == payload.phone_number)
            if payload.phone_number
            else sa_false(),
            (CitizenAlertSubscription.email == payload.email)
            if payload.email
            else sa_false(),
        )
        .first()
    )

    if existing:
        # Update existing subscription properties
        existing.city = payload.city
        existing.language = payload.language
        existing.notify_level = payload.notify_level
        db.commit()
        db.refresh(existing)
        logger.info(f"Updated alert subscription ID {existing.id} for ward {ward.name}")
        return existing

    new_sub = CitizenAlertSubscription(
        city=payload.city,
        ward_id=payload.ward_id,
        phone_number=payload.phone_number,
        email=payload.email,
        language=payload.language,
        notify_level=payload.notify_level,
    )

    db.add(new_sub)
    try:
        db.commit()
        db.refresh(new_sub)
        logger.info(f"Created alert subscription ID {new_sub.id} for ward {ward.name}")
        return new_sub
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database error: {str(e)}")


@router.get("/citizen/subscriptions", response_model=List[CitizenSubscriptionOut])
def get_subscriptions(
    city: str = Query("Kolkata"),
    db: Session = Depends(get_db),
    _user: dict = Depends(require_role("commissioner", "field_officer")),
):
    """Retrieve all alert subscriptions in a city."""
    return (
        db.query(CitizenAlertSubscription)
        .filter(CitizenAlertSubscription.city == city)
        .all()
    )


@router.post("/citizen/alerts/test-digest")
def send_test_alert_digest(
    ward_id: int = Query(..., ge=1),
    email: str | None = Query(None),
    db: Session = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Send an immediate hyperlocal AQI digest preview to the signed-in user or provided email."""
    from app.models import Station
    from app.services.attributor import get_current_aqi_for_ward
    from app.services.citizen_notifier import aqi_to_category_lower
    from app.services.notifier import send_email_notification

    ward = db.query(Ward).filter(Ward.id == ward_id).first()
    if not ward:
        raise HTTPException(status_code=404, detail="Ward not found")

    target_email = (email or user.get("email") or user.get("sub") or "").strip()
    if not target_email:
        raise HTTPException(status_code=400, detail="Provide an email address for digest delivery.")

    stations = db.query(Station).filter(Station.city == ward.city, Station.active).all()
    ward_aqi = get_current_aqi_for_ward(ward, db, stations=stations) or 0.0
    cat = aqi_to_category_lower(ward_aqi).title()
    subject = f"AETHER Commute Digest · {ward.name} AQI {ward_aqi:.0f} ({cat})"
    body = (
        f"AETHER Hyperlocal Commute Digest ({ward.city})\n"
        f"Ward: {ward.name}\n"
        f"Current AQI: {ward_aqi:.0f} ({cat})\n"
        f"Open /citizen to review your daily inhaled PM2.5 dose and cleanest departure window."
    )
    status = send_email_notification(subject=subject, body=body, to_email=target_email)
    return {
        "status": status,
        "ward_name": ward.name,
        "city": ward.city,
        "aqi": round(ward_aqi),
        "category": cat,
        "subject": subject,
    }
