"""AETHER — Database-backed PyJWT Auth, httpOnly Cookie Sessions, CSRF, Signup, Logout Deny-List & RBAC."""

from __future__ import annotations

import base64
import hashlib
import hmac
import ipaddress
import json
import logging
import os
import secrets
import struct
import time
from datetime import datetime, timedelta, timezone
from typing import Callable, Optional
from uuid import uuid4

import bcrypt
import jwt
from fastapi import APIRouter, Cookie, Depends, Header, HTTPException, Request, Response, status
from pydantic import BaseModel, field_validator
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import (
    AuthVerificationToken,
    Organization,
    User,
    UserSession,
    Ward,
    WardMembership,
)
from app.services.cache_store import (
    check_rate_limit,
    clear_failed_logins,
    is_issued_before_revocation,
    is_jti_revoked,
    is_login_locked,
    is_refresh_jti_active,
    record_failed_login,
    revoke_jti,
    revoke_refresh_jti,
    set_user_revoked_before,
    store_refresh_jti,
)

logger = logging.getLogger(__name__)
router = APIRouter()

_ACCESS_TTL_SECONDS = int(os.environ.get("AETHER_ACCESS_TOKEN_TTL_SECONDS", "1800"))  # 30 min
_REFRESH_TTL_SECONDS = int(os.environ.get("AETHER_REFRESH_TOKEN_TTL_SECONDS", "604800"))  # 7 days
_PBKDF2_ITERATIONS = 600_000
_ISSUER = "aether"
_ALGORITHM = "HS256"
_DUMMY_BCRYPT_HASH = bcrypt.hashpw(b"aether-dummy-timing-guard", bcrypt.gensalt(rounds=12))

SESSION_COOKIE_NAME = "aether_session"
REFRESH_COOKIE_NAME = "aether_refresh"
CSRF_COOKIE_NAME = "aether_csrf"


def _is_trusted_proxy(ip_str: str, trusted_entries: set[str]) -> bool:
    if ip_str in trusted_entries:
        return True
    try:
        ip_obj = ipaddress.ip_address(ip_str)
    except ValueError:
        return False
    for entry in trusted_entries:
        if "/" in entry:
            try:
                if ip_obj in ipaddress.ip_network(entry, strict=False):
                    return True
            except ValueError:
                continue
    return False


def get_client_ip(request: Request) -> str:
    """Resolve client IP from X-Forwarded-For only when direct peer is a trusted proxy (IP or CIDR)."""
    peer = request.client.host if request.client else "unknown"
    trusted_raw = os.environ.get("AETHER_TRUSTED_PROXIES", "127.0.0.1,::1,testclient")
    trusted = {p.strip() for p in trusted_raw.split(",") if p.strip()}
    xff = request.headers.get("x-forwarded-for", "")
    if _is_trusted_proxy(peer, trusted):
        if xff:
            parts = [p.strip() for p in xff.split(",") if p.strip()]
            for ip in reversed(parts):
                if not _is_trusted_proxy(ip, trusted):
                    return ip
            if parts:
                return parts[0]
    elif xff and (get_settings().app_env or "").lower() == "production":
        logger.warning(
            "X-Forwarded-For ignored from untrusted peer %s; set AETHER_TRUSTED_PROXIES to trust proxy CIDR.",
            peer,
        )
    return peer

_COMMON_PASSWORDS = {
    "1234567890",
    "0987654321",
    "1111111111",
    "0000000000",
    "password123",
    "password1234",
    "qwerty1234",
    "qwertyuiop",
    "admin12345",
    "letmein123",
    "welcome123",
    "iloveyou12",
    "aether1234",
    "passw0rd12",
}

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


def _cookie_secure(request: Optional[Request] = None) -> bool:
    override = os.environ.get("AETHER_COOKIE_SECURE", "").strip().lower()
    if override in ("true", "1", "yes"):
        return True
    if override in ("false", "0", "no"):
        return False
    settings = get_settings()
    if (settings.app_env or "").lower() == "production":
        return True
    if request is not None:
        proto = request.headers.get("x-forwarded-proto", request.url.scheme)
        return proto == "https"
    return False


def validate_password_policy(password: str) -> str:
    if len(password) < 10:
        raise ValueError("Password must be at least 10 characters long.")
    if len(password) > 128:
        raise ValueError("Password must be 128 characters or fewer.")
    if password.strip().lower() in _COMMON_PASSWORDS:
        raise ValueError("Please choose a less common password.")
    return password


def _prehash_sha256_b64(password: str) -> bytes:
    """Pre-hash arbitrary-length UTF-8 passwords to 44 ASCII bytes so bcrypt never truncates at 72 bytes."""
    return base64.b64encode(hashlib.sha256(password.encode("utf-8")).digest())


def hash_password(password: str) -> str:
    hashed = bcrypt.hashpw(_prehash_sha256_b64(password), bcrypt.gensalt(rounds=12))
    return "bcrypt_sha256$" + hashed.decode("utf-8")


def verify_password(password: str, stored_hash: str) -> bool:
    if stored_hash.startswith("bcrypt_sha256$"):
        raw_bcrypt = stored_hash[len("bcrypt_sha256$"):]
        try:
            return bcrypt.checkpw(_prehash_sha256_b64(password), raw_bcrypt.encode("utf-8"))
        except Exception:
            return False
    if stored_hash.startswith(("$2a$", "$2b$", "$2y$")):
        pw_bytes = password.encode("utf-8")
        if len(pw_bytes) > 72:
            return False
        try:
            return bcrypt.checkpw(pw_bytes, stored_hash.encode("utf-8"))
        except Exception:
            return False
    if stored_hash.startswith("pbkdf2_sha256$"):
        _, salt_hex, expected_hex = stored_hash.split("$", 2)
        dk = hashlib.pbkdf2_hmac(
            "sha256",
            password.encode("utf-8"),
            salt_hex.encode("utf-8"),
            _PBKDF2_ITERATIONS,
        )
        return hmac.compare_digest(dk.hex(), expected_hex)
    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Password reset required",
    )


CANONICAL_ROLES = (
    "citizen",
    "field_officer",
    "technician",
    "ward_official",
    "commissioner",
    "admin",
)


def _generate_totp_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def _totp_at(secret_b32: str, counter: int) -> str:
    padded = secret_b32.upper() + "=" * ((8 - len(secret_b32) % 8) % 8)
    key = base64.b32decode(padded, casefold=True)
    msg = struct.pack(">Q", counter)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = (struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF) % 1_000_000
    return f"{code_int:06d}"


def verify_totp_code(secret_b32: str, code: str, window: int = 1) -> bool:
    clean = (code or "").strip().replace(" ", "")
    if not clean.isdigit() or len(clean) != 6 or not secret_b32:
        return False
    step = int(time.time() // 30)
    for delta in range(-window, window + 1):
        if hmac.compare_digest(_totp_at(secret_b32, step + delta), clean):
            return True
    return False


def _hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _generate_recovery_codes(count: int = 8) -> tuple[list[str], list[str]]:
    plain = [f"{secrets.token_hex(2).upper()}-{secrets.token_hex(2).upper()}" for _ in range(count)]
    hashed = [_hash_token(c) for c in plain]
    return plain, hashed


def _consume_recovery_code(user: User, code: str) -> bool:
    if not user.recovery_codes_hash or not code:
        return False
    try:
        hashes = json.loads(user.recovery_codes_hash)
    except Exception:
        return False
    target = _hash_token(code.strip().upper())
    for idx, stored in enumerate(hashes):
        if hmac.compare_digest(stored, target):
            del hashes[idx]
            user.recovery_codes_hash = json.dumps(hashes)
            return True
    return False


class LoginRequest(BaseModel):
    email: str
    password: str
    mfa_code: Optional[str] = None
    recovery_code: Optional[str] = None


class SignupRequest(BaseModel):
    email: str
    password: str
    name: str

    @field_validator("password")
    @classmethod
    def validate_password_strength(cls, v: str) -> str:
        return validate_password_policy(v)


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, v: str) -> str:
        return validate_password_policy(v)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    role: str
    name: str
    email: str
    expires_in: int
    mfa_enabled: bool = False
    mfa_enrollment_recommended: bool = False


def create_access_token(
    email: str,
    role: str,
    name: str,
    user_id: Optional[int] = None,
    ttl_seconds: int = _ACCESS_TTL_SECONDS,
) -> str:
    now = datetime.now(timezone.utc)
    payload: dict[str, object] = {
        "sub": email,
        "role": role,
        "name": name,
        "type": "access",
        "jti": uuid4().hex,
        "iat": int(now.timestamp()),
        "nbf": int(now.timestamp()),
        "exp": int((now + timedelta(seconds=ttl_seconds)).timestamp()),
        "iss": _ISSUER,
    }
    if user_id is not None:
        payload["uid"] = user_id
    return jwt.encode(payload, _get_jwt_secret(), algorithm=_ALGORITHM)


def create_refresh_token(email: str, role: str, name: str, user_id: Optional[int] = None) -> str:
    now = datetime.now(timezone.utc)
    jti = uuid4().hex
    payload: dict[str, object] = {
        "sub": email,
        "role": role,
        "name": name,
        "type": "refresh",
        "jti": jti,
        "iat": int(now.timestamp()),
        "nbf": int(now.timestamp()),
        "exp": int((now + timedelta(seconds=_REFRESH_TTL_SECONDS)).timestamp()),
        "iss": _ISSUER,
    }
    if user_id is not None:
        payload["uid"] = user_id
    store_refresh_jti(jti, _REFRESH_TTL_SECONDS)
    return jwt.encode(payload, _get_jwt_secret(), algorithm=_ALGORITHM)


def decode_access_token(token: str, expected_type: Optional[str] = None) -> dict:
    try:
        payload = jwt.decode(
            token,
            _get_jwt_secret(),
            algorithms=[_ALGORITHM],
            issuer=_ISSUER,
            options={"require": ["exp", "iat", "nbf", "iss", "jti", "sub"]},
        )
        if expected_type and payload.get("type") != expected_type:
            raise ValueError("wrong token type")
        jti = str(payload.get("jti", ""))
        if is_jti_revoked(jti):
            raise ValueError("revoked")
        if expected_type == "refresh" and not is_refresh_jti_active(jti):
            raise ValueError("refresh inactive")
        uid = payload.get("uid")
        if uid is not None and is_issued_before_revocation(int(uid), int(payload.get("iat", 0))):
            raise ValueError("session revoked by credential change")
        return payload
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
        )


def _extract_token(authorization: Optional[str], session_cookie: Optional[str]) -> Optional[str]:
    if authorization and authorization.lower().startswith("bearer "):
        return authorization.split(" ", 1)[1].strip()
    if session_cookie:
        return session_cookie.strip()
    return None


def _set_auth_cookies(
    response: Response,
    request: Request,
    access_token: str,
    refresh_token: str,
) -> None:
    secure = _cookie_secure(request)
    csrf_token = secrets.token_urlsafe(24)
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=access_token,
        httponly=True,
        secure=secure,
        samesite="lax",
        max_age=_ACCESS_TTL_SECONDS,
        path="/",
    )
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        httponly=True,
        secure=secure,
        samesite="lax",
        max_age=_REFRESH_TTL_SECONDS,
        path="/api/auth",
    )
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value=csrf_token,
        httponly=False,
        secure=secure,
        samesite="lax",
        max_age=_REFRESH_TTL_SECONDS,
        path="/",
    )


def _clear_auth_cookies(response: Response, request: Request) -> None:
    secure = _cookie_secure(request)
    response.delete_cookie(key=SESSION_COOKIE_NAME, path="/", samesite="lax", secure=secure)
    response.delete_cookie(key=REFRESH_COOKIE_NAME, path="/api/auth", samesite="lax", secure=secure)
    response.delete_cookie(key=CSRF_COOKIE_NAME, path="/", samesite="lax", secure=secure)


def _hydrate_user_from_db(payload: dict, db: Session) -> dict:
    """Always verify active status and authoritative role from DB when user exists or token has uid."""
    email = str(payload.get("sub", "")).strip().lower()
    db_user = db.query(User).filter(User.email == email).first()
    if db_user is not None:
        if not db_user.is_active:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Account is inactive",
            )
        if is_issued_before_revocation(db_user.id, int(payload.get("iat", 0))):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session expired after credential or role change",
            )
        payload["uid"] = db_user.id
        payload["role"] = db_user.role
        payload["name"] = db_user.name
        return payload

    is_testing = (get_settings().app_env or "").lower() == "testing"
    if payload.get("uid") is not None or not is_testing:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account not found",
        )
    return payload


def get_current_user(
    authorization: Optional[str] = Header(None),
    aether_session: Optional[str] = Cookie(None),
    db: Session = Depends(get_db),
) -> dict:
    token = _extract_token(authorization, aether_session)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )
    payload = decode_access_token(token)
    return _hydrate_user_from_db(payload, db)


def get_optional_user(
    authorization: Optional[str] = Header(None),
    aether_session: Optional[str] = Cookie(None),
    db: Session = Depends(get_db),
) -> Optional[dict]:
    token = _extract_token(authorization, aether_session)
    if not token:
        return None
    try:
        payload = decode_access_token(token)
        return _hydrate_user_from_db(payload, db)
    except HTTPException:
        return None


def require_role(*allowed_roles: str) -> Callable:
    """Enforce role-based access by default unless AETHER_AUTH_REQUIRED=false."""

    def _checker(
        authorization: Optional[str] = Header(None),
        aether_session: Optional[str] = Cookie(None),
        db: Session = Depends(get_db),
    ) -> Optional[dict]:
        global _WARNED_AUTH_BYPASS
        auth_bypass = os.environ.get("AETHER_AUTH_REQUIRED", "true").lower() == "false"
        has_creds = bool(_extract_token(authorization, aether_session))
        if auth_bypass and not has_creds:
            if not _WARNED_AUTH_BYPASS:
                logger.warning(
                    "SECURITY WARNING: AETHER_AUTH_REQUIRED=false — bypassing RBAC check on unauthenticated request."
                )
                _WARNED_AUTH_BYPASS = True
            return None
        user = get_current_user(authorization, aether_session, db)
        if allowed_roles and user.get("role") not in allowed_roles and user.get("role") != "admin":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Requires one of roles: {', '.join(allowed_roles)}",
            )
        return user

    return _checker


def _issue_session_response(
    response: Response,
    request: Request,
    user: User,
    db: Optional[Session] = None,
) -> TokenResponse:
    access_token = create_access_token(user.email, user.role, user.name, user_id=user.id)
    refresh_token = create_refresh_token(user.email, user.role, user.name, user_id=user.id)
    _set_auth_cookies(response, request, access_token, refresh_token)
    if db is not None:
        try:
            r_payload = decode_access_token(refresh_token, expected_type="refresh")
            r_jti = str(r_payload.get("jti", ""))
            if r_jti:
                db.add(
                    UserSession(
                        user_id=user.id,
                        refresh_jti=r_jti,
                        ip_address=get_client_ip(request)[:64],
                        user_agent=(request.headers.get("user-agent") or "")[:256],
                    )
                )
                db.commit()
        except Exception:
            db.rollback()
    return TokenResponse(
        access_token=access_token,
        role=user.role,
        name=user.name,
        email=user.email,
        expires_in=_ACCESS_TTL_SECONDS,
        mfa_enabled=bool(getattr(user, "mfa_enabled", False)),
        mfa_enrollment_recommended=bool(
            user.role in ("commissioner", "admin") and not getattr(user, "mfa_enabled", False)
        ),
    )


@router.post("/auth/login", response_model=TokenResponse)
def login(body: LoginRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    """Authenticate user with per-(account, IP) rate limiting, exponential backoff, and constant-time check."""
    client_ip = get_client_ip(request)
    email = body.email.strip().lower()
    lock_key = f"{client_ip}:{email}"

    acct_lock_key = f"acct:{email}"
    if is_login_locked(lock_key) or is_login_locked(acct_lock_key):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed login attempts. Try again shortly.",
        )

    if not check_rate_limit(f"auth:login:{lock_key}", limit=5, window_seconds=60):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many login attempts. Please wait a minute and try again.",
        )

    user = db.query(User).filter(User.email == email, User.is_active.is_(True)).first()
    if not user:
        bcrypt.checkpw(b"aether-dummy-timing-guard", _DUMMY_BCRYPT_HASH)
        record_failed_login(lock_key)
        record_failed_login(acct_lock_key, max_attempts=15)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )
    try:
        ok = verify_password(body.password, user.password_hash)
    except HTTPException:
        record_failed_login(lock_key)
        record_failed_login(acct_lock_key, max_attempts=15)
        raise

    if not ok:
        record_failed_login(lock_key)
        record_failed_login(acct_lock_key, max_attempts=15)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    clear_failed_logins(lock_key)
    clear_failed_logins(acct_lock_key)

    if getattr(user, "mfa_enabled", False):
        mfa_ok = False
        if body.mfa_code and user.mfa_secret:
            mfa_ok = verify_totp_code(user.mfa_secret, body.mfa_code)
        elif body.recovery_code:
            mfa_ok = _consume_recovery_code(user, body.recovery_code)
        else:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="MFA code required",
            )
        if not mfa_ok:
            record_failed_login(lock_key)
            record_failed_login(acct_lock_key, max_attempts=15)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid MFA or recovery code",
            )

    if user.password_hash.startswith("pbkdf2_sha256$") or user.password_hash.startswith(("$2a$", "$2b$", "$2y$")):
        user.password_hash = hash_password(body.password)
    user.last_login_at = datetime.now(timezone.utc)
    db.commit()

    try:
        from app.services.audit import record_audit_event

        record_audit_event(
            db,
            actor_username=user.email,
            actor_role=user.role,
            action="auth.login",
            entity_type="user",
            entity_id=user.id,
            details={"client_ip": client_ip, "mfa_used": bool(getattr(user, "mfa_enabled", False))},
            commit=True,
        )
    except Exception as exc:
        logger.warning("Failed to record auth audit event: %s", exc)

    return _issue_session_response(response, request, user, db=db)


@router.post("/auth/signup", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
@router.post("/auth/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def signup(body: SignupRequest, request: Request, response: Response, db: Session = Depends(get_db)):
    """Public signup always creates role='citizen'."""
    client_ip = get_client_ip(request)
    email = body.email.strip().lower()
    if not check_rate_limit(f"auth:signup:{client_ip}:{email}", limit=5, window_seconds=60):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many signup attempts. Please wait a minute and try again.",
        )

    if "@" not in email or "." not in email.split("@", 1)[-1] or not body.name.strip():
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
        password_hash=hash_password(body.password),
        is_active=True,
        email_verified=False,
        last_login_at=datetime.now(timezone.utc),
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    return _issue_session_response(response, request, user, db=db)


@router.post("/auth/refresh", response_model=TokenResponse)
def refresh_session(
    request: Request,
    response: Response,
    aether_refresh: Optional[str] = Cookie(None),
    db: Session = Depends(get_db),
):
    """Rotate refresh token and issue a fresh short-lived httpOnly session cookie."""
    if not aether_refresh:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing refresh token",
        )
    payload = decode_access_token(aether_refresh, expected_type="refresh")
    old_jti = str(payload.get("jti", ""))
    old_exp = int(payload.get("exp", 0))
    ttl = max(1, old_exp - int(datetime.now(timezone.utc).timestamp()))
    revoke_jti(old_jti, ttl)
    revoke_refresh_jti(old_jti)
    existing_sess = db.query(UserSession).filter(UserSession.refresh_jti == old_jti).first()
    if existing_sess and existing_sess.revoked_at is None:
        existing_sess.revoked_at = datetime.now(timezone.utc)
        db.commit()

    email = str(payload.get("sub", "")).strip().lower()
    user = db.query(User).filter(User.email == email, User.is_active.is_(True)).first()
    if not user:
        _clear_auth_cookies(response, request)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Account is inactive or no longer exists",
        )
    return _issue_session_response(response, request, user, db=db)


@router.post("/auth/logout")
def logout(
    request: Request,
    response: Response,
    authorization: Optional[str] = Header(None),
    aether_session: Optional[str] = Cookie(None),
    aether_refresh: Optional[str] = Cookie(None),
    db: Session = Depends(get_db),
):
    """Revoke active session/refresh JTIs and clear httpOnly cookies."""
    token = _extract_token(authorization, aether_session)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing session token",
        )
    payload = decode_access_token(token)
    now_ts = int(datetime.now(timezone.utc).timestamp())
    jti = str(payload.get("jti", ""))
    exp = int(payload.get("exp", 0))
    revoke_jti(jti, max(1, exp - now_ts))

    if aether_refresh:
        try:
            r_payload = decode_access_token(aether_refresh, expected_type="refresh")
            r_jti = str(r_payload.get("jti", ""))
            revoke_jti(r_jti, max(1, int(r_payload.get("exp", 0)) - now_ts))
            revoke_refresh_jti(r_jti)
            sess = db.query(UserSession).filter(UserSession.refresh_jti == r_jti).first()
            if sess and sess.revoked_at is None:
                sess.revoked_at = datetime.now(timezone.utc)
                db.commit()
        except HTTPException:
            pass

    _clear_auth_cookies(response, request)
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
    except Exception as exc:
        logger.warning("Failed to record auth audit event: %s", exc)
    return {"status": "logged_out"}


@router.get("/auth/session")
def get_session_status(
    user: Optional[dict] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    """Non-throwing session probe for frontend hydration (returns 200 even when unauthenticated)."""
    if not user:
        return {"authenticated": False, "user": None}
    email = str(user["sub"]).strip().lower()
    db_user = db.query(User).filter(User.email == email).first()
    return {
        "authenticated": True,
        "user": {
            "id": db_user.id if db_user else user.get("uid"),
            "email": email,
            "role": db_user.role if db_user else user["role"],
            "name": db_user.name if db_user else user["name"],
            "email_verified": db_user.email_verified if db_user else False,
            "phone_number": db_user.phone_number if db_user else None,
            "phone_verified": db_user.phone_verified if db_user else False,
            "mfa_enabled": db_user.mfa_enabled if db_user else False,
        },
    }


@router.get("/auth/me")
def get_me(user: dict = Depends(get_current_user), db: Session = Depends(get_db)):
    """Return the authenticated user's profile."""
    email = str(user["sub"]).strip().lower()
    db_user = db.query(User).filter(User.email == email).first()
    return {
        "id": db_user.id if db_user else user.get("uid"),
        "email": email,
        "role": db_user.role if db_user else user["role"],
        "name": db_user.name if db_user else user["name"],
        "email_verified": db_user.email_verified if db_user else False,
        "phone_number": db_user.phone_number if db_user else None,
        "phone_verified": db_user.phone_verified if db_user else False,
        "mfa_enabled": db_user.mfa_enabled if db_user else False,
    }


@router.post("/auth/change-password")
def change_password(
    body: ChangePasswordRequest,
    request: Request,
    response: Response,
    user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Change password for the currently signed-in user and rotate session."""
    email = str(user["sub"]).strip().lower()
    db_user = db.query(User).filter(User.email == email, User.is_active.is_(True)).first()
    if not db_user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    if not verify_password(body.current_password, db_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Current password is incorrect",
        )
    if body.current_password == body.new_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must differ from current password",
        )

    db_user.password_hash = hash_password(body.new_password)
    db.commit()

    set_user_revoked_before(db_user.id, int(datetime.now(timezone.utc).timestamp()))
    old_jti = str(user.get("jti", ""))
    old_exp = int(user.get("exp", 0))
    if old_jti:
        revoke_jti(old_jti, max(1, old_exp - int(datetime.now(timezone.utc).timestamp())))

    try:
        from app.services.audit import record_audit_event

        record_audit_event(
            db,
            actor_username=db_user.email,
            actor_role=db_user.role,
            action="auth.password_changed",
            entity_type="user",
            entity_id=db_user.id,
            commit=True,
        )
    except Exception as exc:
        logger.warning("Failed to record auth audit event: %s", exc)

    _issue_session_response(response, request, db_user, db=db)
    return {"status": "password_updated"}


class VerifyRequest(BaseModel):
    channel: str  # "email" or "phone"
    phone_number: Optional[str] = None


class VerifyConfirmRequest(BaseModel):
    token: str


class PasswordResetRequest(BaseModel):
    email: str


class PasswordResetConfirmRequest(BaseModel):
    token: str
    new_password: str

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, v: str) -> str:
        return validate_password_policy(v)


class MfaConfirmRequest(BaseModel):
    code: str


class MfaDisableRequest(BaseModel):
    current_password: str
    code: str


class AccountRecoverRequest(BaseModel):
    email: str
    recovery_code: str
    new_password: str

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, v: str) -> str:
        return validate_password_policy(v)


class MembershipAssignRequest(BaseModel):
    user_email: str
    role: str
    ward_id: Optional[int] = None
    organization_slug: Optional[str] = None
    organization_name: Optional[str] = None
    city: str = "Kolkata"


@router.post("/auth/verify/request")
def request_verification(
    body: VerifyRequest,
    request: Request,
    user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Issue a single-use 15-minute verification token for email or phone."""
    channel = (body.channel or "").strip().lower()
    if channel not in ("email", "phone"):
        raise HTTPException(status_code=400, detail="channel must be 'email' or 'phone'")

    email = str(user["sub"]).strip().lower()
    db_user = db.query(User).filter(User.email == email, User.is_active.is_(True)).first()
    if not db_user:
        raise HTTPException(status_code=404, detail="User not found")

    client_ip = get_client_ip(request)
    if not check_rate_limit(f"auth:verify:{client_ip}:{db_user.id}", limit=5, window_seconds=300):
        raise HTTPException(status_code=429, detail="Too many verification requests")

    target = db_user.email
    purpose = "email_verify"
    if channel == "phone":
        phone = (body.phone_number or db_user.phone_number or "").strip()
        if len(phone) < 8:
            raise HTTPException(status_code=400, detail="Valid phone_number required for phone verification")
        db_user.phone_number = phone
        db_user.phone_verified = False
        target = phone
        purpose = "phone_verify"

    raw_token = secrets.token_urlsafe(24)
    now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
    db.add(
        AuthVerificationToken(
            user_id=db_user.id,
            purpose=purpose,
            token_hash=_hash_token(raw_token),
            target=target,
            expires_at=now_naive + timedelta(minutes=15),
        )
    )
    db.commit()

    from app.services.auth_delivery import send_auth_token

    delivered = send_auth_token(channel, target, purpose, raw_token)
    resp = {
        "status": "verification_sent",
        "channel": channel,
        "delivered": delivered,
        "expires_in_seconds": 900,
    }
    if (get_settings().app_env or "").lower() == "testing":
        resp["dev_token"] = raw_token
    return resp


@router.post("/auth/verify/confirm")
def confirm_verification(
    body: VerifyConfirmRequest,
    db: Session = Depends(get_db),
):
    """Confirm email or phone verification using a single-use expiring token."""
    now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
    tok = (
        db.query(AuthVerificationToken)
        .filter(
            AuthVerificationToken.token_hash == _hash_token(body.token.strip()),
            AuthVerificationToken.purpose.in_(["email_verify", "phone_verify"]),
            AuthVerificationToken.used_at.is_(None),
        )
        .first()
    )
    if not tok or tok.expires_at < now_naive:
        raise HTTPException(status_code=400, detail="Invalid or expired verification token")

    db_user = db.query(User).filter(User.id == tok.user_id, User.is_active.is_(True)).first()
    if not db_user:
        raise HTTPException(status_code=404, detail="User not found")

    if tok.purpose == "email_verify":
        db_user.email_verified = True
    else:
        db_user.phone_verified = True
    tok.used_at = now_naive
    db.commit()

    try:
        from app.services.audit import record_audit_event

        record_audit_event(
            db,
            actor_username=db_user.email,
            actor_role=db_user.role,
            action=f"auth.{tok.purpose}_confirmed",
            entity_type="user",
            entity_id=db_user.id,
            commit=True,
        )
    except Exception as exc:
        logger.warning("Failed to record auth audit event: %s", exc)
    return {"status": "verified", "purpose": tok.purpose}


@router.post("/auth/password-reset/request")
def request_password_reset(
    body: PasswordResetRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Issue a single-use 15-minute password reset token without leaking account existence."""
    client_ip = get_client_ip(request)
    email = body.email.strip().lower()
    if not check_rate_limit(f"auth:pwreset:{client_ip}:{email}", limit=5, window_seconds=300):
        raise HTTPException(status_code=429, detail="Too many password reset requests")

    db_user = db.query(User).filter(User.email == email, User.is_active.is_(True)).first()
    dev_token = None
    if db_user:
        raw_token = secrets.token_urlsafe(32)
        now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
        db.add(
            AuthVerificationToken(
                user_id=db_user.id,
                purpose="password_reset",
                token_hash=_hash_token(raw_token),
                target=db_user.email,
                expires_at=now_naive + timedelta(minutes=15),
            )
        )
        db.commit()
        from app.services.auth_delivery import send_auth_token

        send_auth_token("email", db_user.email, "password_reset", raw_token)
        if (get_settings().app_env or "").lower() == "testing":
            dev_token = raw_token

    resp = {"status": "if_account_exists_reset_sent", "expires_in_seconds": 900}
    if dev_token:
        resp["dev_token"] = dev_token
    return resp


@router.post("/auth/password-reset/confirm")
def confirm_password_reset(
    body: PasswordResetConfirmRequest,
    db: Session = Depends(get_db),
):
    """Reset password with an expiring single-use token and revoke all prior sessions."""
    now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
    tok = (
        db.query(AuthVerificationToken)
        .filter(
            AuthVerificationToken.token_hash == _hash_token(body.token.strip()),
            AuthVerificationToken.purpose == "password_reset",
            AuthVerificationToken.used_at.is_(None),
        )
        .first()
    )
    if not tok or tok.expires_at < now_naive:
        raise HTTPException(status_code=400, detail="Invalid or expired password reset token")

    db_user = db.query(User).filter(User.id == tok.user_id, User.is_active.is_(True)).first()
    if not db_user:
        raise HTTPException(status_code=404, detail="User not found")

    db_user.password_hash = hash_password(body.new_password)
    tok.used_at = now_naive
    for sess in db.query(UserSession).filter(UserSession.user_id == db_user.id, UserSession.revoked_at.is_(None)).all():
        sess.revoked_at = now_naive
        revoke_refresh_jti(sess.refresh_jti)
    db.commit()
    set_user_revoked_before(db_user.id, int(datetime.now(timezone.utc).timestamp()))

    try:
        from app.services.audit import record_audit_event

        record_audit_event(
            db,
            actor_username=db_user.email,
            actor_role=db_user.role,
            action="auth.password_reset",
            entity_type="user",
            entity_id=db_user.id,
            commit=True,
        )
    except Exception as exc:
        logger.warning("Failed to record auth audit event: %s", exc)
    return {"status": "password_reset_complete"}


@router.post("/auth/mfa/enroll")
def enroll_mfa(
    user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Generate TOTP secret and single-use recovery codes (requires /auth/mfa/confirm)."""
    email = str(user["sub"]).strip().lower()
    db_user = db.query(User).filter(User.email == email, User.is_active.is_(True)).first()
    if not db_user:
        raise HTTPException(status_code=404, detail="User not found")

    secret_b32 = _generate_totp_secret()
    plain_codes, hashed_codes = _generate_recovery_codes()
    db_user.mfa_secret = secret_b32
    db_user.recovery_codes_hash = json.dumps(hashed_codes)
    db_user.mfa_enabled = False
    db.commit()

    otpauth_uri = f"otpauth://totp/AETHER:{db_user.email}?secret={secret_b32}&issuer=AETHER"
    return {
        "status": "pending_confirmation",
        "secret": secret_b32,
        "otpauth_uri": otpauth_uri,
        "recovery_codes": plain_codes,
    }


@router.post("/auth/mfa/confirm")
def confirm_mfa(
    body: MfaConfirmRequest,
    user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Verify first TOTP code and activate MFA on the account."""
    email = str(user["sub"]).strip().lower()
    db_user = db.query(User).filter(User.email == email, User.is_active.is_(True)).first()
    if not db_user or not db_user.mfa_secret:
        raise HTTPException(status_code=400, detail="MFA enrollment not initiated")
    if not verify_totp_code(db_user.mfa_secret, body.code):
        raise HTTPException(status_code=400, detail="Invalid TOTP verification code")

    db_user.mfa_enabled = True
    db.commit()
    try:
        from app.services.audit import record_audit_event

        record_audit_event(
            db,
            actor_username=db_user.email,
            actor_role=db_user.role,
            action="auth.mfa_enabled",
            entity_type="user",
            entity_id=db_user.id,
            commit=True,
        )
    except Exception as exc:
        logger.warning("Failed to record auth audit event: %s", exc)
    return {"status": "mfa_enabled", "mfa_enabled": True}


@router.post("/auth/mfa/disable")
def disable_mfa(
    body: MfaDisableRequest,
    user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Disable MFA after verifying password and current TOTP or recovery code."""
    email = str(user["sub"]).strip().lower()
    db_user = db.query(User).filter(User.email == email, User.is_active.is_(True)).first()
    if not db_user:
        raise HTTPException(status_code=404, detail="User not found")
    if not verify_password(body.current_password, db_user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid password")
    code_ok = (db_user.mfa_secret and verify_totp_code(db_user.mfa_secret, body.code)) or _consume_recovery_code(
        db_user, body.code
    )
    if not code_ok:
        raise HTTPException(status_code=401, detail="Invalid MFA or recovery code")

    db_user.mfa_enabled = False
    db_user.mfa_secret = None
    db_user.recovery_codes_hash = None
    db.commit()
    return {"status": "mfa_disabled", "mfa_enabled": False}


@router.post("/auth/recover")
def recover_account(
    body: AccountRecoverRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Recover an account using a single-use recovery code, resetting password and revoking sessions."""
    client_ip = get_client_ip(request)
    email = body.email.strip().lower()
    if not check_rate_limit(f"auth:recover:{client_ip}:{email}", limit=5, window_seconds=300):
        raise HTTPException(status_code=429, detail="Too many recovery attempts")

    db_user = db.query(User).filter(User.email == email, User.is_active.is_(True)).first()
    if not db_user or not _consume_recovery_code(db_user, body.recovery_code):
        raise HTTPException(status_code=401, detail="Invalid email or recovery code")

    db_user.password_hash = hash_password(body.new_password)
    now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
    for sess in db.query(UserSession).filter(UserSession.user_id == db_user.id, UserSession.revoked_at.is_(None)).all():
        sess.revoked_at = now_naive
        revoke_refresh_jti(sess.refresh_jti)
    db.commit()
    set_user_revoked_before(db_user.id, int(datetime.now(timezone.utc).timestamp()))
    return {"status": "account_recovered"}


@router.get("/auth/sessions")
def list_sessions(
    user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """List active refresh sessions for the current user."""
    email = str(user["sub"]).strip().lower()
    db_user = db.query(User).filter(User.email == email).first()
    if not db_user:
        return {"sessions": []}
    rows = (
        db.query(UserSession)
        .filter(UserSession.user_id == db_user.id, UserSession.revoked_at.is_(None))
        .order_by(UserSession.created_at.desc())
        .all()
    )
    return {
        "sessions": [
            {
                "id": s.id,
                "ip_address": s.ip_address,
                "user_agent": s.user_agent,
                "created_at": s.created_at.isoformat() if s.created_at else None,
                "last_seen_at": s.last_seen_at.isoformat() if s.last_seen_at else None,
            }
            for s in rows
        ]
    }


@router.delete("/auth/sessions/{session_id}")
def revoke_session(
    session_id: int,
    user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Revoke a specific session belonging to the current user."""
    email = str(user["sub"]).strip().lower()
    db_user = db.query(User).filter(User.email == email).first()
    if not db_user:
        raise HTTPException(status_code=404, detail="User not found")
    sess = (
        db.query(UserSession)
        .filter(UserSession.id == session_id, UserSession.user_id == db_user.id)
        .first()
    )
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found")
    sess.revoked_at = datetime.now(timezone.utc).replace(tzinfo=None)
    revoke_refresh_jti(sess.refresh_jti)
    db.commit()
    return {"status": "session_revoked", "session_id": session_id}


@router.post("/auth/sessions/revoke-all")
def revoke_all_sessions(
    request: Request,
    response: Response,
    user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Revoke all active sessions for the current user."""
    email = str(user["sub"]).strip().lower()
    db_user = db.query(User).filter(User.email == email).first()
    if not db_user:
        raise HTTPException(status_code=404, detail="User not found")
    now_naive = datetime.now(timezone.utc).replace(tzinfo=None)
    for sess in db.query(UserSession).filter(UserSession.user_id == db_user.id, UserSession.revoked_at.is_(None)).all():
        sess.revoked_at = now_naive
        revoke_refresh_jti(sess.refresh_jti)
    db.commit()
    set_user_revoked_before(db_user.id, int(datetime.now(timezone.utc).timestamp()))
    _clear_auth_cookies(response, request)
    return {"status": "all_sessions_revoked"}


@router.get("/auth/memberships")
def get_my_memberships(
    user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return the signed-in user's organization and ward memberships."""
    email = str(user["sub"]).strip().lower()
    db_user = db.query(User).filter(User.email == email).first()
    if not db_user:
        return {"role": user.get("role", "citizen"), "memberships": []}
    rows = db.query(WardMembership).filter(WardMembership.user_id == db_user.id).all()
    out = []
    for m in rows:
        org = db.query(Organization).filter(Organization.id == m.organization_id).first() if m.organization_id else None
        ward = db.query(Ward).filter(Ward.id == m.ward_id).first() if m.ward_id else None
        out.append(
            {
                "id": m.id,
                "role": m.role,
                "organization": {"id": org.id, "slug": org.slug, "name": org.name, "city": org.city} if org else None,
                "ward": {"id": ward.id, "ward_no": ward.ward_no, "name": ward.name, "city": ward.city} if ward else None,
            }
        )
    return {"role": db_user.role, "memberships": out}


@router.post("/auth/admin/memberships")
def assign_membership(
    body: MembershipAssignRequest,
    actor: dict = Depends(require_role("admin", "commissioner")),
    db: Session = Depends(get_db),
):
    """Assign a canonical role and optional organization/ward membership (admin/commissioner only)."""
    role = (body.role or "").strip().lower()
    if role not in CANONICAL_ROLES:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid role '{role}'. Must be one of: {', '.join(CANONICAL_ROLES)}",
        )
    target_user = db.query(User).filter(User.email == body.user_email.strip().lower()).first()
    if not target_user:
        raise HTTPException(status_code=404, detail="Target user not found")

    if role == "admin" and actor.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Only administrators can grant admin role")

    org_id = None
    if body.organization_slug:
        slug = body.organization_slug.strip().lower()
        org = db.query(Organization).filter(Organization.slug == slug).first()
        if not org:
            org = Organization(
                name=(body.organization_name or slug).strip(),
                slug=slug,
                city=body.city,
            )
            db.add(org)
            db.flush()
        org_id = org.id

    if body.ward_id is not None:
        ward = db.query(Ward).filter(Ward.id == body.ward_id).first()
        if not ward:
            raise HTTPException(status_code=404, detail="Ward not found")

    target_user.role = role
    membership = (
        db.query(WardMembership)
        .filter(WardMembership.user_id == target_user.id, WardMembership.ward_id == body.ward_id)
        .first()
    )
    if membership:
        membership.role = role
        if org_id is not None:
            membership.organization_id = org_id
    else:
        membership = WardMembership(
            user_id=target_user.id,
            organization_id=org_id,
            ward_id=body.ward_id,
            role=role,
        )
        db.add(membership)
    db.commit()
    set_user_revoked_before(target_user.id, int(datetime.now(timezone.utc).timestamp()))

    try:
        from app.services.audit import record_audit_event

        record_audit_event(
            db,
            actor_username=str(actor.get("sub", "system")),
            actor_role=str(actor.get("role", "admin")),
            action="auth.membership_assigned",
            entity_type="user",
            entity_id=target_user.id,
            city=body.city,
            details={"assigned_role": role, "ward_id": body.ward_id, "organization_id": org_id},
            commit=True,
        )
    except Exception as exc:
        logger.warning("Failed to record auth audit event: %s", exc)

    return {
        "status": "membership_assigned",
        "user_email": target_user.email,
        "role": target_user.role,
        "ward_id": body.ward_id,
        "organization_id": org_id,
    }
