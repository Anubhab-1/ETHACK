"""
AETHER — Multi-Channel Alert Notification Gateway
Dispatches real-time alerts via Twilio SMS with graceful mock fallback.
"""

from __future__ import annotations

import logging

import requests

from app.config import get_settings

logger = logging.getLogger(__name__)


def send_sms_notification(message: str, to_number: str | None = None) -> str:
    """
    Sends an SMS notification using Twilio if configured, otherwise falls back to simulation.
    """
    settings = get_settings()
    target_num = to_number or settings.twilio_to_number

    if not target_num:
        logger.info("[SMS Gateway] No target phone number specified. Skipping SMS.")
        return "no_recipient"

    if (
        settings.twilio_account_sid
        and settings.twilio_auth_token
        and settings.twilio_from_number
    ):
        try:
            url = f"https://api.twilio.com/2010-04-01/Accounts/{settings.twilio_account_sid}/Messages.json"
            auth = (settings.twilio_account_sid, settings.twilio_auth_token)
            data = {
                "From": settings.twilio_from_number,
                "To": target_num,
                "Body": message,
            }
            res = requests.post(url, auth=auth, data=data, timeout=10)
            if res.status_code == 201:
                sid = res.json().get("sid")
                logger.info(f"📲 Twilio SMS sent successfully. SID: {sid}")
                return f"sent_sms_sid_{sid}"
            else:
                logger.warning(
                    f"⚠️ Twilio API failed with status {res.status_code}: {res.text}"
                )
                return f"failed_http_{res.status_code}"
        except Exception as e:
            logger.error(f"❌ Error invoking Twilio API: {e}")
            return f"error_{str(e)}"

    # Mock fallback (redact phone number in logs for DPDP compliance)
    masked_num = f"***{target_num[-4:]}" if len(target_num) >= 4 else "***"
    logger.info(f"📱 [SMS Simulated Dispatch] To: {masked_num} | Message: {message}")
    return "simulated"


def send_email_notification(subject: str, body: str, to_email: str | None = None) -> str:
    """
    Sends an email alert or morning commute digest via SMTP if configured,
    otherwise logs a masked dry-run dispatch.
    """
    import smtplib
    from email.message import EmailMessage

    if not to_email or "@" not in to_email:
        return "no_recipient"

    settings = get_settings()
    local_part, domain = to_email.split("@", 1)
    masked_email = f"{local_part[:1]}***@{domain}"

    if settings.smtp_host and (settings.smtp_from_email or settings.smtp_user):
        try:
            msg = EmailMessage()
            msg["Subject"] = subject
            msg["From"] = settings.smtp_from_email or settings.smtp_user
            msg["To"] = to_email
            msg.set_content(body)
            if settings.smtp_port == 465:
                with smtplib.SMTP_SSL(settings.smtp_host, settings.smtp_port, timeout=10) as server:
                    if settings.smtp_user and settings.smtp_password:
                        server.login(settings.smtp_user, settings.smtp_password)
                    server.send_message(msg)
            else:
                with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as server:
                    server.starttls()
                    if settings.smtp_user and settings.smtp_password:
                        server.login(settings.smtp_user, settings.smtp_password)
                    server.send_message(msg)
            logger.info(f"📧 SMTP email sent to {masked_email} | Subject: {subject}")
            return "sent_email"
        except Exception as exc:
            logger.error(f"❌ SMTP dispatch error to {masked_email}: {exc}")
            return f"error_{exc}"

    logger.info(f"📧 [Email Simulated Dispatch] To: {masked_email} | Subject: {subject}")
    return "simulated"
