"""
AETHER — FastAPI Main Application
Urban Air Quality Intelligence Platform
"""

from __future__ import annotations

import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import get_settings
from app.database import create_tables

settings = get_settings()


class _JsonLogFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        import json as _json
        from datetime import datetime, timezone

        payload = {
            "ts": datetime.now(timezone.utc).isoformat(),
            "level": record.levelname,
            "env": settings.app_env,
            "logger": record.name,
            "msg": record.getMessage(),
        }
        if record.exc_info:
            payload["exc"] = self.formatException(record.exc_info)
        return _json.dumps(payload)


if settings.log_format.lower() == "json" or (settings.app_env or "").lower() in ("production", "staging"):
    _handler = logging.StreamHandler()
    _handler.setFormatter(_JsonLogFormatter())
    logging.root.handlers = [_handler]
    logging.root.setLevel(logging.INFO)
else:
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s — %(message)s"
    )
logging.getLogger("sqlalchemy.engine").setLevel(logging.WARNING)
logger = logging.getLogger(__name__)

if settings.sentry_dsn:
    try:
        # pyrefly: ignore[missing-import]
        import sentry_sdk

        sentry_sdk.init(
            dsn=settings.sentry_dsn,
            sample_rate=settings.sentry_error_sample_rate,
            traces_sample_rate=settings.sentry_traces_sample_rate,
            profile_session_sample_rate=settings.sentry_profiles_sample_rate,
            environment=settings.app_env,
            release=os.getenv("AETHER_RELEASE", "aether@2.0.0"),
        )
        logger.info("Sentry monitoring initialized (env=%s).", settings.app_env)
    except Exception as exc:
        logger.warning(f"Sentry initialization failed (non-critical): {exc}")


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup: initialize dev tables (prod uses `alembic upgrade head`), scheduler, and background refresh."""
    logger.info("🌫️  AETHER starting up...")

    is_testing = (settings.app_env or "").lower() == "testing"
    is_prod = (settings.app_env or "").lower() == "production"

    if not is_testing:
        if not is_prod:
            create_tables()
            from app.scripts.bootstrap import run_bootstrap

            run_bootstrap()
        else:
            from app.services.cache_store import _get_redis

            allow_mem = os.environ.get("AETHER_ALLOW_IN_MEMORY_CACHE", "false").lower() == "true"
            if _get_redis() is None:
                if allow_mem:
                    logger.warning("Redis unavailable; running single-worker in-memory cache fallback (AETHER_ALLOW_IN_MEMORY_CACHE=true).")
                else:
                    raise RuntimeError("Redis connection is required in production for rate limiting.")
            from app.scripts.bootstrap import run_bootstrap

            run_bootstrap(include_mock_reports=False)

        from app.database import SessionLocal
        import threading

        # Optional env-driven bootstrap admin for fresh cloud deployments
        boot_email = (os.environ.get("AETHER_BOOTSTRAP_ADMIN_EMAIL") or "").strip().lower()
        boot_password = os.environ.get("AETHER_BOOTSTRAP_ADMIN_PASSWORD") or ""
        boot_name = (os.environ.get("AETHER_BOOTSTRAP_ADMIN_NAME") or "AETHER Administrator").strip()
        if boot_email and len(boot_password) >= 8:
            adm_db = SessionLocal()
            try:
                from app.models import User
                from app.api.auth import hash_password

                if not adm_db.query(User).filter(User.email == boot_email).first():
                    adm_db.add(
                        User(
                            email=boot_email,
                            name=boot_name,
                            password_hash=hash_password(boot_password),
                            role="admin",
                            is_active=True,
                            email_verified=True,
                        )
                    )
                    adm_db.commit()
                    logger.info("Bootstrapped initial admin account from env for %s", boot_email)
            except Exception as adm_exc:
                adm_db.rollback()
                logger.warning("Admin bootstrap skipped: %s", adm_exc)
            finally:
                adm_db.close()

        def _bg_refresh():
            bg_db = SessionLocal()
            try:
                from app.scripts.refresh_data import refresh_all
                from app.scheduler import schedule_fast_retry

                logger.info("📡 Running initial database WAQI/weather refresh in background...")
                res = refresh_all(bg_db)
                logger.info("📡 Initial database refresh complete.")
                if isinstance(res, dict) and res.get("needs_retry"):
                    schedule_fast_retry(attempt=1)
            except Exception as exc:
                logger.error(f"Startup data refresh error: {exc}")
            finally:
                bg_db.close()

        threading.Thread(target=_bg_refresh, daemon=True).start()

        # Start APScheduler background scheduler
        from app.scheduler import start_scheduler

        start_scheduler()
    else:
        logger.info(
            "🧪 Running in testing mode — skipping DB migrations, seeds, external API syncs, and scheduler."
        )

    logger.info(
        "✅ AETHER National v2.0 ready — 5-agent constitutional intelligence online!"
    )
    app.state.started = True
    app.state.shutting_down = False
    yield

    app.state.shutting_down = True
    if not is_testing:
        logger.info("AETHER shutting down background scheduler...")
        from app.scheduler import shutdown_scheduler

        shutdown_scheduler()
    logger.info("AETHER shutting down...")


app = FastAPI(
    title="AETHER API — National Edition",
    description=(
        "Urban Air Quality Intelligence Platform — ET AI Hackathon 2026\n\n"
        "**v2.0 National Upgrade:** 5-agent constitutional intelligence, "
        "causal impact analysis (synthetic control), in-memory knowledge graph (NetworkX/Neo4j-ready), "
        "PINN dispersion simulation, PMF source apportionment with 95% CI, "
        "OR-Tools inspector routing, RAG legal advisory."
    ),
    version="2.0.0",
    lifespan=lifespan,
)

# CORS — explicit allowed origins from ALLOWED_ORIGINS env (no runtime auto-appending)
origins = [o.strip() for o in settings.allowed_origins.split(",") if o.strip()]
if not origins and (settings.app_env or "").lower() != "production":
    origins = ["http://localhost:3000"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_origin_regex=r"^https://ethack(?:-[a-z0-9-]+)?\.vercel\.app$",
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Request-ID", "X-CSRF-Token"],
)
app.add_middleware(GZipMiddleware, minimum_size=1000)

# Sliding-window rate limiter (Redis-backed when REDIS_URL is set, else in-memory)
_RATE_LIMITS: dict[tuple[str, str], int] = {
    ("POST", "/api/advisory/ask"): 20,
    ("POST", "/api/reports"): 15,
    ("POST", "/api/reports/upload-photo"): 10,
    ("POST", "/api/citizen/subscribe"): 10,
    ("POST", "/api/forecast/train"): 5,
    ("POST", "/api/agents/simulation"): 10,
    ("POST", "/api/auth/login"): 20,
    ("POST", "/api/auth/signup"): 10,
    ("POST", "/api/auth/register"): 10,
    ("POST", "/api/auth/password-reset/request"): 5,
    ("POST", "/api/auth/password-reset/confirm"): 10,
    ("POST", "/api/auth/verify/request"): 5,
    ("POST", "/api/auth/recover"): 5,
}

_CSRF_EXEMPT_PATHS = {
    "/api/auth/login",
    "/api/auth/signup",
    "/api/auth/register",
    "/api/auth/verify/confirm",
    "/api/auth/password-reset/request",
    "/api/auth/password-reset/confirm",
    "/api/auth/recover",
}

_MAX_REQUEST_BODY_BYTES = 2 * 1024 * 1024  # 2 MB general limit (photo upload enforces 5 MB separately)


@app.middleware("http")
async def security_and_size_middleware(request, call_next):
    import hmac
    from fastapi.responses import JSONResponse

    if (
        request.method in ("POST", "PUT", "PATCH", "DELETE")
        and request.url.path not in _CSRF_EXEMPT_PATHS
    ):
        has_auth_header = bool(request.headers.get("authorization"))
        has_session_cookie = bool(
            request.cookies.get("aether_session") or request.cookies.get("aether_refresh")
        )
        if has_session_cookie and not has_auth_header:
            csrf_cookie = request.cookies.get("aether_csrf") or ""
            csrf_header = request.headers.get("x-csrf-token") or ""
            if not csrf_cookie or not csrf_header or not hmac.compare_digest(csrf_cookie, csrf_header):
                return JSONResponse(
                    status_code=403,
                    content={"detail": "CSRF validation failed."},
                )

    if request.url.path != "/api/reports/upload-photo":
        content_len = request.headers.get("content-length")
        if content_len and content_len.isdigit() and int(content_len) > _MAX_REQUEST_BODY_BYTES:
            return JSONResponse(
                status_code=413,
                content={"detail": "Request payload exceeds 2 MB limit."},
            )

    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; img-src 'self' data: https://*.tile.openstreetmap.org https://*.basemaps.cartocdn.com; "
        "connect-src 'self' https:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'"
    )
    if (settings.app_env or "").lower() == "production":
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response


@app.middleware("http")
async def rate_limit_middleware(request, call_next):
    from fastapi.responses import JSONResponse
    from app.api.auth import decode_access_token
    from app.services.cache_store import check_rate_limit

    is_testing = (settings.app_env or "").lower() == "testing"
    limit = _RATE_LIMITS.get((request.method, request.url.path))
    if limit and not is_testing:
        from app.api.auth import _extract_token, get_client_ip

        client_ip = get_client_ip(request)
        if (get_settings().app_env or "").lower() == "production":
            logger.info("rate_limit check ip=%s path=%s", client_ip, request.url.path)
        ip_key = f"{client_ip}:{request.method}:{request.url.path}"
        if not check_rate_limit(ip_key, limit, window_seconds=60):
            return JSONResponse(
                status_code=429,
                content={
                    "error": "Too Many Requests",
                    "detail": f"Rate limit exceeded ({limit} requests/minute). Please try again shortly.",
                },
            )
        raw_token = _extract_token(
            request.headers.get("authorization"),
            request.cookies.get("aether_session"),
        )
        if raw_token:
            try:
                user_payload = decode_access_token(raw_token)
                user_sub = user_payload.get("sub")
                if user_sub:
                    user_key = f"user:{user_sub}:{request.method}:{request.url.path}"
                    if not check_rate_limit(user_key, limit, window_seconds=60):
                        return JSONResponse(
                            status_code=429,
                            content={
                                "error": "Too Many Requests",
                                "detail": "Per-user rate limit exceeded. Please try again shortly.",
                            },
                        )
            except Exception:
                pass
    return await call_next(request)


# Note: FastAPI's built-in HTTPException and RequestValidationError handlers take precedence over this handler.
@app.exception_handler(Exception)
async def global_exception_handler(request, exc: Exception):
    from fastapi.responses import JSONResponse

    req_id = getattr(request.state, "request_id", None)
    logger.exception(f"[{req_id}] Unhandled exception on {request.url.path}: {exc}")
    return JSONResponse(
        status_code=500,
        content={
            "error": "Internal Server Error",
            "detail": "An unexpected server error occurred.",
            "request_id": req_id,
        },
    )


@app.middleware("http")
async def add_request_tracing(request, call_next):
    import time
    import uuid
    from app.services.observability import record_request_metric, trace_id_var

    request_id = request.headers.get("X-Request-ID") or request.headers.get("X-Trace-ID") or str(uuid.uuid4())
    request.state.request_id = request_id
    token = trace_id_var.set(request_id)

    logger.info(f"[{request_id}] {request.method} {request.url.path} - STARTED")
    start_time = time.time()

    try:
        response = await call_next(request)
        process_time = (time.time() - start_time) * 1000
        record_request_metric(request.method, request.url.path, response.status_code, process_time)
        logger.info(
            f"[{request_id}] {request.method} {request.url.path} - "
            f"{response.status_code} ({process_time:.2f}ms)"
        )
        response.headers["X-Request-ID"] = request_id
        response.headers["X-Trace-ID"] = request_id
        response.headers["X-Process-Time-Ms"] = f"{process_time:.2f}"
        return response
    except Exception as e:
        process_time = (time.time() - start_time) * 1000
        record_request_metric(request.method, request.url.path, 500, process_time)
        logger.exception(
            f"[{request_id}] {request.method} {request.url.path} - "
            f"FAILED with exception: {e} ({process_time:.2f}ms)"
        )
        raise e
    finally:
        trace_id_var.reset(token)


from app.api import (  # noqa: E402
    advisory,
    agents,
    agents_advanced,
    aqi,
    attribution,
    attribution_advanced,
    audit,
    auth,
    causal_impact,
    citizen,
    diagnostics,
    enforcement_advanced,
    forecast,
    forecast_advanced,
    forecast_models,
    health,
    observability,
    reports,
    simulation,
    ws,
)

app.include_router(auth.router, prefix="/api", tags=["Auth"])
app.include_router(health.router, prefix="/api", tags=["Health"])
app.include_router(aqi.router, prefix="/api", tags=["AQI"])
app.include_router(forecast.router, prefix="/api", tags=["Forecast"])
app.include_router(attribution.router, prefix="/api", tags=["Attribution"])
app.include_router(advisory.router, prefix="/api", tags=["Advisory"])
app.include_router(agents.router, prefix="/api", tags=["Agents"])
app.include_router(diagnostics.router, prefix="/api", tags=["Diagnostics"])
app.include_router(simulation.router, prefix="/api", tags=["Simulation"])
app.include_router(reports.router, prefix="/api", tags=["Citizen Reports"])
app.include_router(ws.router, prefix="/api", tags=["WebSockets"])
app.include_router(citizen.router, prefix="/api", tags=["Citizen Alerts"])

# Advanced National Upgrade Routers
app.include_router(forecast_advanced.router, tags=["Forecast Advanced"])
app.include_router(forecast_models.router, tags=["Models"])
app.include_router(attribution_advanced.router, tags=["Attribution Advanced"])
app.include_router(causal_impact.router, tags=["Causal Impact"])
app.include_router(enforcement_advanced.router, tags=["Enforcement Advanced"])
app.include_router(agents_advanced.router, tags=["Agents Advanced"])
app.include_router(audit.router, tags=["Audit"])
app.include_router(observability.router, tags=["Observability"])

_UPLOADS_DIR = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "uploads"
)
os.makedirs(_UPLOADS_DIR, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=_UPLOADS_DIR), name="uploads")


@app.get("/")
def root():
    return {
        "name": "AETHER",
        "tagline": "From measurement to intervention — intelligence that cleans the air.",
        "docs": "/docs",
        "version": "2.0.0",
    }
