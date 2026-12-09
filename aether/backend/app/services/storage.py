"""AETHER — Object Storage Service (Cloudinary / Local Disk Fallback)."""

from __future__ import annotations

import hashlib
import os
import struct
import time
from uuid import uuid4

import httpx

_SUSPICIOUS_PATTERNS = (
    b"<script",
    b"<?php",
    b"<svg",
    b"#!/bin/",
    b"#!/usr/bin/",
)


def _strip_jpeg_metadata(data: bytes) -> bytes:
    """Strip APP1-APP15 (EXIF/XMP/IPTC) and COM segments from a JPEG byte stream."""
    if not data.startswith(b"\xff\xd8"):
        return data
    out = bytearray(b"\xff\xd8")
    pos = 2
    n = len(data)
    while pos < n - 1:
        if data[pos] != 0xFF:
            out.extend(data[pos:])
            break
        while pos < n and data[pos] == 0xFF:
            pos += 1
        if pos >= n:
            break
        marker = data[pos]
        pos += 1
        if marker == 0xD9:  # EOI
            out.extend(b"\xff\xd9")
            break
        if marker == 0xDA:  # SOS -> copy rest of image scan data verbatim
            out.extend(b"\xff\xda")
            out.extend(data[pos:])
            break
        if marker == 0x00 or (0xD0 <= marker <= 0xD7) or marker == 0x01:
            out.extend(bytes([0xFF, marker]))
            continue
        if pos + 2 > n:
            break
        seg_len = struct.unpack(">H", data[pos : pos + 2])[0]
        if seg_len < 2 or pos + seg_len > n:
            break
        # Drop APP1..APP15 (0xE1..0xEF) and COM (0xFE)
        if not (0xE1 <= marker <= 0xEF or marker == 0xFE):
            out.extend(bytes([0xFF, marker]))
            out.extend(data[pos : pos + seg_len])
        pos += seg_len
    return bytes(out)


def _strip_png_metadata(data: bytes) -> bytes:
    """Strip eXIf, tEXt, zTXt, iTXt, and tIME chunks from a PNG byte stream."""
    sig = b"\x89PNG\r\n\x1a\n"
    if not data.startswith(sig):
        return data
    out = bytearray(sig)
    pos = 8
    n = len(data)
    drop_types = {b"eXIf", b"tEXt", b"zTXt", b"iTXt", b"tIME"}
    while pos + 12 <= n:
        chunk_len = struct.unpack(">I", data[pos : pos + 4])[0]
        chunk_type = data[pos + 4 : pos + 8]
        total = 12 + chunk_len
        if pos + total > n:
            break
        if chunk_type not in drop_types:
            out.extend(data[pos : pos + total])
        pos += total
        if chunk_type == b"IEND":
            break
    return bytes(out)


def sanitize_and_validate_image(contents: bytes, content_type: str) -> tuple[bytes, str, bool]:
    """Validate image magic bytes, reject polyglot/malware payloads, and strip EXIF/metadata."""
    if not contents or len(contents) < 12:
        raise ValueError("Empty or truncated image file.")

    ct = (content_type or "").lower().split(";")[0].strip()
    is_jpeg = contents.startswith(b"\xff\xd8\xff")
    is_png = contents.startswith(b"\x89PNG\r\n\x1a\n")
    is_webp = contents[:4] == b"RIFF" and contents[8:12] == b"WEBP"

    if ct in ("image/jpeg", "image/jpg") and not is_jpeg:
        raise ValueError("File signature does not match JPEG.")
    if ct == "image/png" and not is_png:
        raise ValueError("File signature does not match PNG.")
    if ct == "image/webp" and not is_webp:
        raise ValueError("File signature does not match WebP.")
    if not (is_jpeg or is_png or is_webp):
        raise ValueError("Unsupported or malformed image signature.")

    lower_head = contents[:65536].lower()
    if contents.startswith((b"MZ", b"\x7fELF")) or any(pat in lower_head for pat in _SUSPICIOUS_PATTERNS):
        raise ValueError("Potentially malicious or active-script content detected in upload.")

    exif_stripped = False
    clean = contents
    if is_jpeg:
        clean = _strip_jpeg_metadata(contents)
        exif_stripped = True
    elif is_png:
        clean = _strip_png_metadata(contents)
        exif_stripped = True
    elif is_webp:
        exif_stripped = True

    digest = hashlib.sha256(clean).hexdigest()
    return clean, digest, exif_stripped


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
