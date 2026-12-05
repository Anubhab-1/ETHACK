"""AETHER — Object Storage Service (Cloudinary / Local Disk Fallback)."""

from __future__ import annotations

import hashlib
import os
import time
from uuid import uuid4

import httpx


def store_report_image(contents: bytes, ext: str, content_type: str) -> str:
    """Upload image bytes to Cloudinary if configured, else save to local /uploads/reports/."""
    cloud_name = os.getenv("CLOUDINARY_CLOUD_NAME", "").strip()
    api_key = os.getenv("CLOUDINARY_API_KEY", "").strip()
    api_secret = os.getenv("CLOUDINARY_API_SECRET", "").strip()

    if cloud_name and api_key and api_secret:
        timestamp = int(time.time())
        folder = "aether_reports"
        sig_str = f"folder={folder}&timestamp={timestamp}{api_secret}"
        signature = hashlib.sha1(sig_str.encode("utf-8")).hexdigest()
        upload_url = f"https://api.cloudinary.com/v1_1/{cloud_name}/image/upload"
        try:
            with httpx.Client(timeout=10.0) as client:
                res = client.post(
                    upload_url,
                    data={
                        "api_key": api_key,
                        "timestamp": str(timestamp),
                        "folder": folder,
                        "signature": signature,
                    },
                    files={"file": (f"{uuid4().hex}{ext}", contents, content_type)},
                )
                res.raise_for_status()
                secure_url = res.json().get("secure_url")
                if secure_url:
                    return secure_url
        except Exception:
            pass

    uploads_dir = os.path.join(
        os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
        "uploads",
        "reports",
    )
    os.makedirs(uploads_dir, exist_ok=True)
    filename = f"{uuid4().hex}{ext}"
    file_path = os.path.join(uploads_dir, filename)
    with open(file_path, "wb") as f:
        f.write(contents)
    return f"/uploads/reports/{filename}"
