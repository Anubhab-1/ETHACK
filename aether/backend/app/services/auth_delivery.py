"""Auth verification & password reset token delivery via SMTP or Twilio SMS."""
from __future__ import annotations

import logging
import smtplib
from email.message import EmailMessage

import httpx

from app.config import get_settings

logger = logging.getLogger(__name__)


def send_auth_token(channel: str, target: str, purpose: str, raw_token: str) -> bool:
    """Deliver a single-use auth token via SMTP (email) or Twilio (SMS). Returns True if delivered."""
    settings = get_settings()
    if channel == "email":
        if not (settings.smtp_host and settings.smtp_from_email):
            logger.info("SMTP not configured; skipping email delivery for %s (%s)", purpose, target)
            return False
        msg = EmailMessage()
        msg["Subject"] = "AETHER Security Verification" if purpose != "password_reset" else "AETHER Password Reset"
        msg["From"] = settings.smtp_from_email
        msg["To"] = target
        msg.set_content(
            f"Your single-use AETHER {purpose.replace('_', ' ')} token is:\n\n"
            f"{raw_token}\n\nThis token expires in 15 minutes."
        )
        try:
            with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as server:
                server.starttls()
                if settings.smtp_user and settings.smtp_password:
                    server.login(settings.smtp_user, settings.smtp_password)
                server.send_message(msg)
            return True
        except Exception as exc:
            logger.warning("Failed to send auth email to %s: %s", target, exc)
            return False

    if channel == "phone":
        if not (settings.twilio_account_sid and settings.twilio_auth_token and settings.twilio_from_number):
            logger.info("Twilio not configured; skipping SMS delivery for %s (%s)", purpose, target)
            return False
        url = f"https://api.twilio.com/2010-04-01/Accounts/{settings.twilio_account_sid}/Messages.json"
        try:
            with httpx.Client(timeout=10.0) as client:
                resp = client.post(
                    url,
                    auth=(settings.twilio_account_sid, settings.twilio_auth_token),
                    data={
                        "From": settings.twilio_from_number,
                        "To": target,
                        "Body": f"AETHER verification code (valid 15m): {raw_token}",
                    },
                )
                resp.raise_for_status()
            return True
        except Exception as exc:
            logger.warning("Failed to send auth SMS to %s: %s", target, exc)
            return False

    return False
