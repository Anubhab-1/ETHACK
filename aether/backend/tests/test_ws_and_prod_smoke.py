"""Smoke tests for WebSocket live streaming, production-environment guards, and Redis integration."""
from __future__ import annotations

import asyncio
from unittest.mock import patch

import pytest
from starlette.websockets import WebSocketDisconnect

from app.api.auth import create_access_token, hash_password
from app.config import Settings
from app.models import User


def test_websocket_live_stream_and_city_subscribe(client, db):
    user = User(
        email="ws_smoke@example.com",
        name="WS Smoke",
        role="citizen",
        password_hash=hash_password("StrongPass#2026!"),
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = create_access_token(user.email, user.role, user.name, user_id=user.id)

    # Disallowed origin rejected
    client.cookies.set("aether_session", token)
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(
            "/api/ws/live?city=Kolkata",
            headers={"origin": "https://evil.example.com"},
        ):
            pass

    # Valid cookie + allowed origin connects and streams JSON telemetry
    with client.websocket_connect(
        "/api/ws/live?city=Kolkata",
        headers={"origin": "http://localhost:3000"},
    ) as ws:
        msg = ws.receive_json()
        assert msg["type"] == "telemetry_update"
        assert msg["city"] == "Kolkata"
        ws.send_json({"type": "subscribe", "city": "Delhi"})


def test_production_environment_security_and_redis_requirement(monkeypatch):
    # Production requires strong JWT secret
    with pytest.raises(ValueError, match="AETHER_JWT_SECRET"):
        Settings(
            app_env="production",
            allowed_origins="https://aether.example.com",
            jwt_secret="short",
        )

    # Production blocks wildcard CORS
    with pytest.raises(ValueError, match="ALLOWED_ORIGINS"):
        Settings(
            app_env="production",
            allowed_origins="*",
            jwt_secret="x" * 32,
        )

    # Production blocks insecure cookies
    monkeypatch.setenv("AETHER_COOKIE_SECURE", "false")
    with pytest.raises(ValueError, match="AETHER_COOKIE_SECURE"):
        Settings(
            app_env="production",
            allowed_origins="https://aether.example.com",
            jwt_secret="x" * 32,
        )
    monkeypatch.delenv("AETHER_COOKIE_SECURE", raising=False)

    # Valid production settings pass
    prod = Settings(
        app_env="production",
        allowed_origins="https://aether.example.com",
        jwt_secret="x" * 32,
    )
    assert prod.app_env == "production"

    # Production lifespan blocks startup if Redis is unavailable
    from app import main as app_main

    async def _run_lifespan():
        async with app_main.lifespan(app_main.app):
            pass

    with patch.object(app_main, "settings", prod), \
         patch("app.services.cache_store._get_redis", return_value=None):
        with pytest.raises(RuntimeError, match="Redis connection is required in production"):
            asyncio.run(_run_lifespan())


def test_redis_rate_limit_and_distributed_lock_with_fake_redis():
    from app.services import cache_store

    class FakePipe:
        def __init__(self, store):
            self.store = store
            self.ops = []

        def zremrangebyscore(self, k, min_s, max_s):
            self.ops.append(("rem", k, max_s))
            return self

        def zcard(self, k):
            self.ops.append(("card", k))
            return self

        def zadd(self, k, mapping):
            self.ops.append(("add", k, mapping))
            return self

        def expire(self, k, ttl):
            self.ops.append(("exp", k, ttl))
            return self

        def execute(self):
            res = []
            for op in self.ops:
                if op[0] == "rem":
                    z = self.store.setdefault(op[1], {})
                    for mk in [m for m, sc in z.items() if sc <= op[2]]:
                        del z[mk]
                    res.append(0)
                elif op[0] == "card":
                    res.append(len(self.store.get(op[1], {})))
                elif op[0] == "add":
                    self.store.setdefault(op[1], {}).update(op[2])
                    res.append(1)
                elif op[0] == "exp":
                    res.append(True)
            return res

    class FakeRedis:
        def __init__(self):
            self.kv = {}
            self.zsets = {}

        def pipeline(self):
            return FakePipe(self.zsets)

        def set(self, k, v, nx=False, ex=None):
            if nx and k in self.kv:
                return False
            self.kv[k] = v
            return True

        def eval(self, script, numkeys, key, token):
            if self.kv.get(key) == token:
                del self.kv[key]
                return 1
            return 0

    fake = FakeRedis()
    with patch.object(cache_store, "_get_redis", return_value=fake):
        assert cache_store.check_rate_limit("test:bucket", limit=2, window_seconds=60) is True
        assert cache_store.check_rate_limit("test:bucket", limit=2, window_seconds=60) is True
        assert cache_store.check_rate_limit("test:bucket", limit=2, window_seconds=60) is False

        tok = cache_store.acquire_distributed_lock("redis:smoke_lock", ttl_seconds=30)
        assert tok is not None
        assert cache_store.acquire_distributed_lock("redis:smoke_lock", ttl_seconds=30) is None
        assert cache_store.release_distributed_lock("redis:smoke_lock", "wrong") is False
        assert cache_store.release_distributed_lock("redis:smoke_lock", tok) is True
