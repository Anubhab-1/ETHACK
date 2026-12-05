"""AETHER — Distributed Cache & Sliding-Window Rate Limiter.

Uses Redis when REDIS_URL is configured (for multi-worker production),
and falls back cleanly to an in-memory TTL store in single-node dev.
"""

from __future__ import annotations

import json
import os
import time
from typing import Any, Optional

_REDIS_CLIENT = None
_REDIS_INIT_DONE = False
_MEM_CACHE: dict[str, tuple[float, Any]] = {}
_MEM_RATE_BUCKETS: dict[str, list[float]] = {}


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
