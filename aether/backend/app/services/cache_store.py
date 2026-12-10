"""AETHER — Distributed Cache, Sliding-Window Rate Limiter, Lockout & JTI Deny-List.

Uses Redis when REDIS_URL is configured (mandatory in production),
and falls back to an in-memory LRU/TTL store in dev/testing with a loud warning.
"""

from __future__ import annotations

import hashlib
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
_MEM_LOCKOUTS: dict[str, tuple[int, float]] = {}  # key -> (lock_strikes, locked_until)
_MEM_JTI_DENYLIST: OrderedDict[str, float] = OrderedDict()  # jti -> exp_ts
_MEM_REFRESH_HASHES: dict[str, float] = {}  # sha256(jti) -> exp_ts
_MEM_USER_REVOKED_BEFORE: dict[int, int] = {}  # user_id -> unix_ts
_MAX_LRU_JTI = 10_000
_WARNED_MEM_DENYLIST = False


_REDIS_LAST_RETRY_TS: float = 0.0
_REDIS_RETRY_INTERVAL = 30.0


def _get_redis():
    global _REDIS_CLIENT, _REDIS_INIT_DONE, _REDIS_LAST_RETRY_TS
    if _REDIS_CLIENT is not None:
        return _REDIS_CLIENT
    now = time.time()
    if _REDIS_INIT_DONE and (now - _REDIS_LAST_RETRY_TS) < _REDIS_RETRY_INTERVAL:
        return None
    _REDIS_INIT_DONE = True
    _REDIS_LAST_RETRY_TS = now
    redis_url = os.getenv("REDIS_URL", "").strip()
    if not redis_url:
        return None
    try:
        import redis  # type: ignore

        client = redis.Redis.from_url(
            redis_url,
            decode_responses=True,
            socket_timeout=5.0,
            socket_connect_timeout=5.0,
        )
        client.ping()
        _REDIS_CLIENT = client
    except Exception as exc:
        logger.warning("Redis connection failed (%s); using in-memory fallback temporarily.", exc)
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
            import secrets

            rkey = f"aether:rl:{bucket_key}"
            member = f"{now:.6f}:{secrets.token_hex(4)}"
            pipe = client.pipeline()
            pipe.zremrangebyscore(rkey, 0, now - window_seconds)
            pipe.zcard(rkey)
            pipe.zadd(rkey, {member: now})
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


def _hash_jti(jti: str) -> str:
    return hashlib.sha256(jti.encode("utf-8")).hexdigest()


def store_refresh_jti(jti: str, ttl_seconds: int) -> None:
    ttl = max(1, int(ttl_seconds))
    digest = _hash_jti(jti)
    client = _get_redis()
    if client is not None:
        try:
            client.setex(f"aether:refresh:{digest}", ttl, "1")
            return
        except Exception:
            pass
    _MEM_REFRESH_HASHES[digest] = time.time() + ttl


def is_refresh_jti_active(jti: str) -> bool:
    digest = _hash_jti(jti)
    client = _get_redis()
    if client is not None:
        try:
            return bool(client.exists(f"aether:refresh:{digest}"))
        except Exception:
            pass
    exp_ts = _MEM_REFRESH_HASHES.get(digest)
    if exp_ts is None:
        return False
    if time.time() > exp_ts:
        _MEM_REFRESH_HASHES.pop(digest, None)
        return False
    return True


def revoke_refresh_jti(jti: str) -> None:
    digest = _hash_jti(jti)
    client = _get_redis()
    if client is not None:
        try:
            client.delete(f"aether:refresh:{digest}")
            return
        except Exception:
            pass
    _MEM_REFRESH_HASHES.pop(digest, None)


def set_user_revoked_before(user_id: int, ts: Optional[int] = None) -> None:
    cutoff = int(ts if ts is not None else time.time())
    client = _get_redis()
    if client is not None:
        try:
            client.set(f"aether:user_revoked_before:{user_id}", str(cutoff))
            return
        except Exception:
            pass
    _MEM_USER_REVOKED_BEFORE[user_id] = cutoff


def is_issued_before_revocation(user_id: int, iat: int) -> bool:
    client = _get_redis()
    if client is not None:
        try:
            raw = client.get(f"aether:user_revoked_before:{user_id}")
            if raw is not None and int(iat) < int(raw):
                return True
            return False
        except Exception:
            pass
    cutoff = _MEM_USER_REVOKED_BEFORE.get(user_id)
    return cutoff is not None and int(iat) < int(cutoff)


def is_login_locked(lock_key: str) -> bool:
    """Return True if (account, IP) key is currently in exponential-backoff lockout."""
    client = _get_redis()
    if client is not None:
        try:
            return bool(client.exists(f"aether:login_lock:{lock_key}"))
        except Exception:
            pass

    _, locked_until = _MEM_LOCKOUTS.get(lock_key, (0, 0.0))
    if locked_until > time.time():
        return True
    return False


def record_failed_login(
    lock_key: str,
    max_attempts: int = 5,
    window_sec: int = 600,
    base_lock_sec: int = 30,
) -> bool:
    """Record failed login; apply exponential backoff (30s, 60s, 120s, 300s, max 900s) after max_attempts."""
    now = time.time()
    client = _get_redis()
    if client is not None:
        try:
            fkey = f"aether:login_fail:{lock_key}"
            skey = f"aether:login_strikes:{lock_key}"
            count = client.incr(fkey)
            if count == 1:
                client.expire(fkey, window_sec)
            if count >= max_attempts:
                strikes = int(client.incr(skey))
                client.expire(skey, 3600)
                lock_sec = min(900, base_lock_sec * (2 ** max(0, strikes - 1)))
                client.setex(f"aether:login_lock:{lock_key}", lock_sec, "1")
                client.delete(fkey)
                return True
            return False
        except Exception:
            pass

    bucket = [t for t in _MEM_RATE_BUCKETS.get(f"fail:{lock_key}", []) if now - t < window_sec]
    bucket.append(now)
    _MEM_RATE_BUCKETS[f"fail:{lock_key}"] = bucket
    if len(bucket) >= max_attempts:
        prev_strikes, _ = _MEM_LOCKOUTS.get(lock_key, (0, 0.0))
        strikes = prev_strikes + 1
        lock_sec = min(900, base_lock_sec * (2 ** max(0, strikes - 1)))
        _MEM_LOCKOUTS[lock_key] = (strikes, now + lock_sec)
        _MEM_RATE_BUCKETS.pop(f"fail:{lock_key}", None)
        return True
    return False


def clear_failed_logins(lock_key: str) -> None:
    client = _get_redis()
    if client is not None:
        try:
            client.delete(
                f"aether:login_fail:{lock_key}",
                f"aether:login_lock:{lock_key}",
                f"aether:login_strikes:{lock_key}",
            )
            return
        except Exception:
            pass
    _MEM_RATE_BUCKETS.pop(f"fail:{lock_key}", None)
    _MEM_LOCKOUTS.pop(lock_key, None)


_MEM_DIST_LOCKS: dict[str, tuple[str, float]] = {}
_RELEASE_LUA = (
    "if redis.call('get', KEYS[1]) == ARGV[1] then "
    "return redis.call('del', KEYS[1]) else return 0 end"
)


def acquire_distributed_lock(lock_name: str, ttl_seconds: int = 120) -> Optional[str]:
    """Acquire a distributed lock via Redis SET NX EX (or in-memory fallback). Returns lock token or None."""
    import secrets

    token = secrets.token_hex(16)
    client = _get_redis()
    if client is not None:
        try:
            ok = client.set(f"aether:lock:{lock_name}", token, nx=True, ex=ttl_seconds)
            return token if ok else None
        except Exception:
            pass

    now = time.time()
    existing = _MEM_DIST_LOCKS.get(lock_name)
    if existing and existing[1] > now:
        return None
    _MEM_DIST_LOCKS[lock_name] = (token, now + ttl_seconds)
    return token


def release_distributed_lock(lock_name: str, token: Optional[str]) -> bool:
    """Release a distributed lock only if the caller owns the lock token."""
    if not token:
        return False
    client = _get_redis()
    if client is not None:
        try:
            res = client.eval(_RELEASE_LUA, 1, f"aether:lock:{lock_name}", token)
            return bool(res)
        except Exception:
            pass

    existing = _MEM_DIST_LOCKS.get(lock_name)
    if existing and existing[0] == token:
        _MEM_DIST_LOCKS.pop(lock_name, None)
        return True
    return False
