"""AETHER — Database-backed PyJWT Auth, Registration, Logout Deny-List & RBAC."""

from __future__ import annotations

import hashlib
import hmac
import logging
import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Callable, Optional
from uuid import uuid4

import jwt
from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel, field_validator
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import User
from app.services.cache_store import (
    clear_failed_logins,
    is_jti_revoked,
    is_login_locked,
    record_failed_login,
    revoke_jti,
)

logger = logging.getLogger(__name__)
router = APIRouter()

_TOKEN_TTL_SECONDS = int(os.environ.get("AETHER_TOKEN_TTL_SECONDS", "86400"))
_PBKDF2_ITERATIONS = 600_000
_ISSUER = "aether"
_ALGORITHM = "HS256"

_EPHEMERAL_DEV_SECRET: Optional[str] = None
_WARNED_AUTH_BYPASS = False


def _get_jwt_secret() -> str:
    global _EPHEMERAL_DEV_SECRET
    settings = get_settings()
    secret = settings.jwt_secret or os.environ.get("AETHER_JWT_SECRET", "")
    if secret:
        return secret
    if (settings.app_env or "").lower() == "production":
        raise RuntimeError("AETHER_JWT_SECRET must be set in production.")
    if _EPHEMERAL_DEV_SECRET is None:
        _EPHEMERAL_DEV_SECRET = secrets.token_urlsafe(32)
        logger.warning(
            "SECURITY WARNING: AETHER_JWT_SECRET not set — generated ephemeral dev JWT secret for this process."
        )
    return _EPHEMERAL_DEV_SECRET


def _get_seed_password(env_var: str, role_label: str) -> str:
    val = os.environ.get(env_var, "").strip()
    if val:
        return val
    settings = get_settings()
    if (settings.app_env or "").lower() == "production":
        raise RuntimeError(f"{env_var} must be set in production to seed {role_label}.")
    generated = secrets.token_urlsafe(14)
    logger.warning(f"DEV SEED: Generated random password for {role_label} ({env_var}): {generated}")
    return generated


def _hash_password(password: str, salt: Optional[str] = None) -> str:
    salt_hex = salt or secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt_hex.encode("utf-8"),
        _PBKDF2_ITERATIONS,
    )
    return f"pbkdf2_sha256${salt_hex}${dk.hex()}"


def _verify_password(password: str, stored_hash: str) -> bool:
    if not stored_hash.startswith("pbkdf2_sha256$"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Password reset required",
        )
    _, salt_hex, expected_hex = stored_hash.split("$", 2)
    dk = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt_hex.encode("utf-8"),
        _PBKDF2_ITERATIONS,
    )
    return hmac.compare_digest(dk.hex(), expected_hex)


def ensure_default_users(db: Session) -> None:
    """Seed default role accounts into the users table if empty."""
    try:
        if db.query(User).count() > 0:
            return
    except Exception:
        return

    accounts = [
        ("commissioner@aether.cv", "Municipal Commissioner", "commissioner", "AETHER_COMMISSIONER_PASS"),
        ("officer@aether.cv", "Field Inspector", "field_officer", "AETHER_OFFICER_PASS"),
        ("citizen@aether.cv", "Resident Citizen", "citizen", "AETHER_CITIZEN_PASS"),
    ]
    for email, name, role, env_var in accounts:
        raw_pw = _get_seed_password(env_var, email)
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

    @field_validator("password")
    @classmethod
    def validate_password_strength(cls, v: str) -> str:
        if len(v) < 10:
            raise ValueError("Password must be at least 10 characters long.")
        return v


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    role: str
    name: str
    expires_in: int


def create_access_token(email: str, role: str, name: str) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": email,
        "role": role,
        "name": name,
        "jti": uuid4().hex,
        "iat": int(now.timestamp()),
        "nbf": int(now.timestamp()),
        "exp": int((now + timedelta(seconds=_TOKEN_TTL_SECONDS)).timestamp()),
        "iss": _ISSUER,
    }
    return jwt.encode(payload, _get_jwt_secret(), algorithm=_ALGORITHM)


def decode_access_token(token: str) -> dict:
    try:
        payload = jwt.decode(
            token,
            _get_jwt_secret(),
            algorithms=[_ALGORITHM],
            issuer=_ISSUER,
            options={"require": ["exp", "iat", "nbf", "iss", "jti", "sub"]},
        )
        if is_jti_revoked(str(payload.get("jti", ""))):
            raise ValueError("revoked")
        return payload
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
        )


def get_current_user(authorization: Optional[str] = Header(None)) -> dict:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Bearer token",
        )
    token = authorization.split(" ", 1)[1].strip()
    return decode_access_token(token)


def require_role(*allowed_roles: str) -> Callable:
    """Enforce role-based access by default unless AETHER_AUTH_REQUIRED=false."""

    def _checker(authorization: Optional[str] = Header(None)) -> Optional[dict]:
        global _WARNED_AUTH_BYPASS
        auth_bypass = os.environ.get("AETHER_AUTH_REQUIRED", "true").lower() == "false"
        if auth_bypass and not authorization:
            if not _WARNED_AUTH_BYPASS:
                logger.warning(
                    "SECURITY WARNING: AETHER_AUTH_REQUIRED=false — bypassing RBAC check on unauthenticated request."
                )
                _WARNED_AUTH_BYPASS = True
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
def login(body: LoginRequest, request: Request, db: Session = Depends(get_db)):
    """Authenticate a user against the database with per-IP brute-force lockout."""
    client_ip = request.client.host if request.client else "unknown"
    if is_login_locked(client_ip):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed login attempts. Try again in 15 minutes.",
        )

    ensure_default_users(db)
    email = body.email.strip().lower()
    user = db.query(User).filter(User.email == email, User.is_active.is_(True)).first()
    if not user:
        record_failed_login(client_ip)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )
    try:
        ok = _verify_password(body.password, user.password_hash)
    except HTTPException:
        record_failed_login(client_ip)
        raise

    if not ok:
        locked = record_failed_login(client_ip)
        if locked:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many failed login attempts. Try again in 15 minutes.",
            )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    clear_failed_logins(client_ip)
    token = create_access_token(user.email, user.role, user.name)
    try:
        from app.services.audit import record_audit_event

        record_audit_event(
            db,
            actor_username=user.email,
            actor_role=user.role,
            action="auth.login",
            entity_type="user",
            entity_id=user.id,
            details={"client_ip": client_ip},
            commit=True,
        )
    except Exception:
        pass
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
    if "@" not in email or not body.name.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Valid email and name are required.",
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


@router.post("/auth/logout")
def logout(authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    """Revoke the current Bearer token by adding its jti to the deny-list until expiry."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Bearer token",
        )
    token = authorization.split(" ", 1)[1].strip()
    payload = decode_access_token(token)
    jti = str(payload.get("jti", ""))
    exp = int(payload.get("exp", 0))
    ttl = max(1, exp - int(datetime.now(timezone.utc).timestamp()))
    revoke_jti(jti, ttl)
    try:
        from app.services.audit import record_audit_event

        record_audit_event(
            db,
            actor_username=str(payload.get("sub", "unknown")),
            actor_role=str(payload.get("role", "unknown")),
            action="auth.logout",
            entity_type="session",
            entity_id=jti,
            commit=True,
        )
    except Exception:
        pass
    return {"status": "logged_out"}


@router.get("/auth/me")
def get_me(user: dict = Depends(get_current_user)):
    """Return the authenticated user's profile from their Bearer token."""
    return {
        "email": user["sub"],
        "role": user["role"],
        "name": user["name"],
    }
