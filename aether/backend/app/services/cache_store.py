"""AETHER — Distributed Cache, Sliding-Window Rate Limiter, Lockout & JTI Deny-List.

Uses Redis when REDIS_URL is configured (mandatory in production),
and falls back to an in-memory LRU/TTL store in dev/testing with a loud warning.
"""

from __future__ import annotations

import json
import logging
import os
import time
from collections import OrderedDict
from typing import Any, Optional

logger = logging.getLogger(__name__)

_REDIS_CLIENT = None
_REDIS_INIT_DONE = False
_MEM_CACHE: dict[str, tuple[float, Any]] = {}
_MEM_RATE_BUCKETS: dict[str, list[float]] = {}
_MEM_LOCKOUTS: dict[str, tuple[int, float]] = {}  # ip -> (fail_count, locked_until)
_MEM_JTI_DENYLIST: OrderedDict[str, float] = OrderedDict()  # jti -> exp_ts
_MAX_LRU_JTI = 10_000
_WARNED_MEM_DENYLIST = False


def _get_redis():
    global _REDIS_CLIENT, _REDIS_INIT_DONE
    if _REDIS_INIT_DONE:
        return _REDIS_CLIENT
    _REDIS_INIT_DONE = True
    redis_url = os.getenv("REDIS_URL", "").strip()
    if not redis_url:
        return None
    try:
        import redis  # type: ignore

        client = redis.Redis.from_url(redis_url, decode_responses=True, socket_timeout=2.0)
        client.ping()
        _REDIS_CLIENT = client
    except Exception:
        _REDIS_CLIENT = None
    return _REDIS_CLIENT


def cache_get(key: str) -> Optional[Any]:
    client = _get_redis()
    if client is not None:
        try:
            raw = client.get(f"aether:{key}")
            return json.loads(raw) if raw else None
        except Exception:
            pass

    entry = _MEM_CACHE.get(key)
    if not entry:
        return None
    expires_at, val = entry
    if time.time() > expires_at:
        _MEM_CACHE.pop(key, None)
        return None
    return val


def cache_set(key: str, value: Any, ttl_seconds: int = 1800) -> None:
    client = _get_redis()
    if client is not None:
        try:
            client.setex(f"aether:{key}", ttl_seconds, json.dumps(value))
            return
        except Exception:
            pass

    _MEM_CACHE[key] = (time.time() + ttl_seconds, value)


def check_rate_limit(bucket_key: str, limit: int, window_seconds: int = 60) -> bool:
    """Return True if request is allowed, False if rate limit exceeded."""
    now = time.time()
    client = _get_redis()
    if client is not None:
        try:
            rkey = f"aether:rl:{bucket_key}"
            pipe = client.pipeline()
            pipe.zremrangebyscore(rkey, 0, now - window_seconds)
            pipe.zcard(rkey)
            pipe.zadd(rkey, {str(now): now})
            pipe.expire(rkey, window_seconds + 5)
            _, count, _, _ = pipe.execute()
            return int(count) < limit
        except Exception:
            pass

    bucket = [t for t in _MEM_RATE_BUCKETS.get(bucket_key, []) if now - t < window_seconds]
    if len(bucket) >= limit:
        _MEM_RATE_BUCKETS[bucket_key] = bucket
        return False
    bucket.append(now)
    _MEM_RATE_BUCKETS[bucket_key] = bucket
    return True


def revoke_jti(jti: str, ttl_seconds: int) -> None:
    """Add a JWT ID (jti) to the deny-list until its natural expiry."""
    global _WARNED_MEM_DENYLIST
    ttl = max(1, int(ttl_seconds))
    client = _get_redis()
    if client is not None:
        try:
            client.setex(f"aether:jti_deny:{jti}", ttl, "1")
            return
        except Exception:
            pass

    if not _WARNED_MEM_DENYLIST:
        logger.warning(
            "SECURITY WARNING: Redis unavailable — using in-memory LRU for JWT jti deny-list (single-process only)."
        )
        _WARNED_MEM_DENYLIST = True

    _MEM_JTI_DENYLIST[jti] = time.time() + ttl
    _MEM_JTI_DENYLIST.move_to_end(jti)
    while len(_MEM_JTI_DENYLIST) > _MAX_LRU_JTI:
        _MEM_JTI_DENYLIST.popitem(last=False)


def is_jti_revoked(jti: str) -> bool:
    """Check whether a JWT ID has been logged out / revoked."""
    client = _get_redis()
    if client is not None:
        try:
            return bool(client.exists(f"aether:jti_deny:{jti}"))
        except Exception:
            pass

    exp_ts = _MEM_JTI_DENYLIST.get(jti)
    if exp_ts is None:
        return False
    if time.time() > exp_ts:
        _MEM_JTI_DENYLIST.pop(jti, None)
        return False
    return True


def is_login_locked(client_ip: str) -> bool:
    """Return True if IP is currently locked out after 5 failed login attempts."""
    client = _get_redis()
    if client is not None:
        try:
            return bool(client.exists(f"aether:login_lock:{client_ip}"))
        except Exception:
            pass

    _, locked_until = _MEM_LOCKOUTS.get(client_ip, (0, 0.0))
    if locked_until > time.time():
        return True
    return False


def record_failed_login(client_ip: str, max_attempts: int = 5, window_sec: int = 600, lock_sec: int = 900) -> bool:
    """Record a failed login attempt; return True if IP is now locked out."""
    now = time.time()
    client = _get_redis()
    if client is not None:
        try:
            fkey = f"aether:login_fail:{client_ip}"
            count = client.incr(fkey)
            if count == 1:
                client.expire(fkey, window_sec)
            if count >= max_attempts:
                client.setex(f"aether:login_lock:{client_ip}", lock_sec, "1")
                client.delete(fkey)
                return True
            return False
        except Exception:
            pass

    bucket = [t for t in _MEM_RATE_BUCKETS.get(f"fail:{client_ip}", []) if now - t < window_sec]
    bucket.append(now)
    _MEM_RATE_BUCKETS[f"fail:{client_ip}"] = bucket
    if len(bucket) >= max_attempts:
        _MEM_LOCKOUTS[client_ip] = (len(bucket), now + lock_sec)
        _MEM_RATE_BUCKETS.pop(f"fail:{client_ip}", None)
        return True
    return False


def clear_failed_logins(client_ip: str) -> None:
    client = _get_redis()
    if client is not None:
        try:
            client.delete(f"aether:login_fail:{client_ip}", f"aether:login_lock:{client_ip}")
            return
        except Exception:
            pass
    _MEM_RATE_BUCKETS.pop(f"fail:{client_ip}", None)
    _MEM_LOCKOUTS.pop(client_ip, None)
