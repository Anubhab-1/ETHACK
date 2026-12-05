"""AETHER — Database-backed Token Auth, Registration & Role-Based Access Control (RBAC)."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from typing import Callable, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User

router = APIRouter()

_SECRET = os.environ.get("AETHER_JWT_SECRET", "aether-dev-secret-change-in-prod").encode("utf-8")
_TOKEN_TTL_SECONDS = int(os.environ.get("AETHER_TOKEN_TTL_SECONDS", "86400"))

_DEFAULT_USERS = [
    (
        "commissioner@aether.cv",
        "Municipal Commissioner",
        "commissioner",
        os.environ.get("AETHER_COMMISSIONER_PASS", "aether-comm-2026"),
    ),
    (
        "officer@aether.cv",
        "Field Inspector",
        "field_officer",
        os.environ.get("AETHER_OFFICER_PASS", "aether-field-2026"),
    ),
    (
        "citizen@aether.cv",
        "Resident Citizen",
        "citizen",
        os.environ.get("AETHER_CITIZEN_PASS", "aether-citizen-2026"),
    ),
]


def _hash_password(password: str, salt: Optional[str] = None) -> str:
    salt_hex = salt or secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt_hex.encode("utf-8"), 100_000)
    return f"pbkdf2_sha256${salt_hex}${dk.hex()}"


def _verify_password(password: str, stored_hash: str) -> bool:
    if stored_hash.startswith("pbkdf2_sha256$"):
        _, salt_hex, expected_hex = stored_hash.split("$", 2)
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt_hex.encode("utf-8"), 100_000)
        return hmac.compare_digest(dk.hex(), expected_hex)
    # Legacy sha256 fallback
    return hmac.compare_digest(hashlib.sha256(password.encode()).hexdigest(), stored_hash)


def ensure_default_users(db: Session) -> None:
    """Seed default role accounts into the users table if empty."""
    try:
        if db.query(User).count() > 0:
            return
    except Exception:
        return

    for email, name, role, raw_pw in _DEFAULT_USERS:
        db.add(
            User(
                email=email.lower(),
                name=name,
                role=role,
                password_hash=_hash_password(raw_pw),
                is_active=True,
            )
        )
    db.commit()


class LoginRequest(BaseModel):
    email: str
    password: str


class RegisterRequest(BaseModel):
    email: str
    password: str
    name: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    role: str
    name: str
    expires_in: int


def _b64_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64_decode(data: str) -> bytes:
    padding = "=" * ((4 - len(data) % 4) % 4)
    return base64.urlsafe_b64decode(data + padding)


def create_access_token(email: str, role: str, name: str) -> str:
    header = _b64_encode(json.dumps({"alg": "HS256", "typ": "JWT"}).encode("utf-8"))
    payload = _b64_encode(
        json.dumps(
            {
                "sub": email,
                "role": role,
                "name": name,
                "exp": int(time.time()) + _TOKEN_TTL_SECONDS,
            }
        ).encode("utf-8")
    )
    signing_input = f"{header}.{payload}".encode("ascii")
    sig = _b64_encode(hmac.new(_SECRET, signing_input, hashlib.sha256).digest())
    return f"{header}.{payload}.{sig}"


def decode_access_token(token: str) -> dict:
    try:
        parts = token.split(".")
        if len(parts) != 3:
            raise ValueError("Invalid token structure")
        header_b64, payload_b64, sig_b64 = parts
        signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
        expected_sig = _b64_encode(hmac.new(_SECRET, signing_input, hashlib.sha256).digest())
        if not hmac.compare_digest(sig_b64, expected_sig):
            raise ValueError("Invalid token signature")
        payload = json.loads(_b64_decode(payload_b64))
        if int(payload.get("exp", 0)) < int(time.time()):
            raise ValueError("Token expired")
        return payload
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid or expired token: {exc}",
        ) from exc


def get_current_user(authorization: Optional[str] = Header(None)) -> dict:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Bearer token",
        )
    token = authorization.split(" ", 1)[1].strip()
    return decode_access_token(token)


def require_role(*allowed_roles: str) -> Callable:
    """Dependency enforcing role-based access when AETHER_AUTH_REQUIRED=true or APP_ENV=production."""

    def _checker(authorization: Optional[str] = Header(None)) -> Optional[dict]:
        is_prod = os.environ.get("APP_ENV", "development").lower() == "production"
        auth_required = is_prod or os.environ.get("AETHER_AUTH_REQUIRED", "false").lower() == "true"
        if not auth_required and not authorization:
            return None
        user = get_current_user(authorization)
        if allowed_roles and user.get("role") not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Requires one of roles: {', '.join(allowed_roles)}",
            )
        return user

    return _checker


@router.post("/auth/login", response_model=TokenResponse)
def login(body: LoginRequest, db: Session = Depends(get_db)):
    """Authenticate a user against the database and return a signed bearer token."""
    ensure_default_users(db)
    email = body.email.strip().lower()
    user = db.query(User).filter(User.email == email, User.is_active.is_(True)).first()
    if not user or not _verify_password(body.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )
    token = create_access_token(user.email, user.role, user.name)
    return TokenResponse(
        access_token=token,
        role=user.role,
        name=user.name,
        expires_in=_TOKEN_TTL_SECONDS,
    )


@router.post("/auth/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(body: RegisterRequest, db: Session = Depends(get_db)):
    """Register a new citizen account and return a signed bearer token."""
    ensure_default_users(db)
    email = body.email.strip().lower()
    if "@" not in email or len(body.password) < 6 or not body.name.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Valid email, name, and password (min 6 chars) are required.",
        )
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    user = User(
        email=email,
        name=body.name.strip(),
        role="citizen",
        password_hash=_hash_password(body.password),
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    token = create_access_token(user.email, user.role, user.name)
    return TokenResponse(
        access_token=token,
        role=user.role,
        name=user.name,
        expires_in=_TOKEN_TTL_SECONDS,
    )


@router.get("/auth/me")
def get_me(user: dict = Depends(get_current_user)):
    """Return the authenticated user's profile from their Bearer token."""
    return {
        "email": user["sub"],
        "role": user["role"],
        "name": user["name"],
    }
