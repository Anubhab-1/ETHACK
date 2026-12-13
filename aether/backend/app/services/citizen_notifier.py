"""
AETHER — Citizen Alert Notification Engine
Dispatches hyperlocal SMS warnings when ward air quality crosses user-defined safety thresholds.
"""

from __future__ import annotations

import hashlib
import logging

from sqlalchemy.orm import Session

from app.models import CitizenAlertSubscription, Station, Ward
from app.services.attributor import get_current_aqi_for_ward
from app.services.notifier import send_email_notification, send_sms_notification

logger = logging.getLogger(__name__)

# Map string notify_levels to CPCB breakpoints
NOTIFY_LEVEL_THRESHOLDS = {
    "good": 0.0,
    "satisfactory": 51.0,
    "moderate": 101.0,
    "poor": 201.0,
    "very_poor": 301.0,
    "severe": 401.0,
}


def aqi_to_category_lower(aqi: float) -> str:
    if aqi <= 50:
        return "good"
    if aqi <= 100:
        return "satisfactory"
    if aqi <= 200:
        return "moderate"
    if aqi <= 300:
        return "poor"
    if aqi <= 400:
        return "very poor"
    return "severe"


def evaluate_citizen_alerts(db: Session, city: str):
    """
    Checks active citizen subscriptions in a city against live ward-level AQI.
    Triggers Twilio SMS notifications when thresholds are breached.
    """
    logger.info(f"🔔 Running citizen alert evaluation for {city}...")

    subscriptions = (
        db.query(CitizenAlertSubscription)
        .filter(CitizenAlertSubscription.city == city)
        .all()
    )

    if not subscriptions:
        logger.info(f"No active citizen alert subscriptions for {city}.")
        return

    stations = db.query(Station).filter(Station.city == city, Station.active).all()

    for sub in subscriptions:
        ward = db.query(Ward).filter(Ward.id == sub.ward_id).first()
        if not ward:
            continue

        # Compute hyperlocal interpolated AQI for this ward
        ward_aqi = get_current_aqi_for_ward(ward, db, stations=stations)
        if ward_aqi is None:
            continue

        # Check threshold
        threshold = NOTIFY_LEVEL_THRESHOLDS.get(sub.notify_level.lower(), 201.0)

        if ward_aqi >= threshold:
            category = aqi_to_category_lower(ward_aqi).upper()
            message = (
                f"⚠️ AETHER Hyperlocal AQI Alert!\n"
                f"Ward: {ward.name}\n"
                f"Current AQI: {ward_aqi:.1f} ({category})\n"
                f"Recommendation: Health risk is elevated. Please stay indoors, close windows, and wear an N95 mask outside."
            )
            recipient = sub.phone_number or sub.email or "anonymous"
            recipient_masked = hashlib.sha256(recipient.encode("utf-8")).hexdigest()[:10]
            logger.info(
                f"🚨 Dispatched alert to subscriber#{recipient_masked} in {sub.language} for Ward {ward.name}"
            )

            # Send notification (SMS + Email)
            if sub.phone_number:
                send_sms_notification(message, to_number=sub.phone_number)
            if sub.email:
                send_email_notification(
                    subject=f"AETHER Alert: {ward.name} AQI {ward_aqi:.0f} ({category})",
                    body=message,
                    to_email=sub.email,
                )


def send_morning_commute_digests(db: Session, city: str | None = None) -> dict:
    """
    Send scheduled morning commute air-quality digests to active subscribers
    with current ward AQI and the cleanest upcoming outdoor window.
    """
    query = db.query(CitizenAlertSubscription)
    if city:
        query = query.filter(CitizenAlertSubscription.city == city)
    subscriptions = query.all()
    if not subscriptions:
        return {"dispatched": 0, "channels": []}

    dispatched = 0
    channels: list[str] = []
    for sub in subscriptions:
        ward = db.query(Ward).filter(Ward.id == sub.ward_id).first()
        if not ward:
            continue
        stations = db.query(Station).filter(Station.city == sub.city, Station.active).all()
        ward_aqi = get_current_aqi_for_ward(ward, db, stations=stations)
        if ward_aqi is None:
            continue
        cat = aqi_to_category_lower(ward_aqi).title()
        body = (
            f"Good morning — AETHER Daily Air Digest ({sub.city})\n"
            f"Ward: {ward.name}\n"
            f"Current AQI: {ward_aqi:.0f} ({cat})\n"
            f"Tip: Check your Exposure Twin on /citizen for your optimal departure window."
        )
        if sub.email:
            res = send_email_notification(
                subject=f"AETHER Morning Digest · {ward.name} AQI {ward_aqi:.0f}",
                body=body,
                to_email=sub.email,
            )
            channels.append(f"email:{res}")
            dispatched += 1
        elif sub.phone_number:
            res = send_sms_notification(body, to_number=sub.phone_number)
            channels.append(f"sms:{res}")
            dispatched += 1

    return {"dispatched": dispatched, "channels": channels}
