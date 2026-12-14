"""
AETHER — Open-Meteo Weather Data Fetcher
Fetches free hourly weather data for any city.
No API key required.
"""

from __future__ import annotations

import logging
import time
from datetime import datetime, timezone
from typing import Optional

import requests
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Weather

logger = logging.getLogger(__name__)
settings = get_settings()

CITY_COORDS = {
    "Kolkata": {"lat": 22.5726, "lon": 88.3639},
    "Delhi": {"lat": 28.6139, "lon": 77.2090},
    "Mumbai": {"lat": 19.0760, "lon": 72.8777},
}

_WEATHER_FC_CACHE: dict[tuple[str, int], tuple[float, list[dict]]] = {}
_WEATHER_HIST_CACHE: dict[str, tuple[float, list[dict]]] = {}
_OPEN_METEO_COOLDOWN_UNTIL: float = 0.0


def fetch_weather(city: str = "Kolkata", db: Optional[Session] = None) -> list[dict]:
    """Fetch hourly weather from Open-Meteo API with TTL cache and 429 rate-limit backoff."""
    global _OPEN_METEO_COOLDOWN_UNTIL
    now_mono = time.monotonic()

    cached = _WEATHER_HIST_CACHE.get(city)
    if cached and cached[0] > now_mono:
        return cached[1]

    if now_mono < _OPEN_METEO_COOLDOWN_UNTIL:
        logger.warning(f"Open-Meteo cooldown active ({int(_OPEN_METEO_COOLDOWN_UNTIL - now_mono)}s left); skipping fetch for {city}")
        return cached[1] if cached else []

    coords = CITY_COORDS.get(city, CITY_COORDS["Kolkata"])
    past_days = 7
    if db is not None:
        has_recent = db.query(Weather.id).filter(Weather.city == city, Weather.is_forecast.is_(False)).first()
        if has_recent:
            past_days = 2

    try:
        params: dict[str, str | int | float] = {
            "latitude": coords["lat"],
            "longitude": coords["lon"],
            "hourly": "temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,surface_pressure,precipitation",
            "timezone": "UTC",
            "past_days": past_days,
            "forecast_days": 0,
        }
        resp = requests.get(settings.open_meteo_base, params=params, timeout=15)
        if resp.status_code == 429:
            retry_after = resp.headers.get("Retry-After")
            cooldown_sec = min(900, max(120, int(retry_after))) if (retry_after and retry_after.isdigit()) else 300
            _OPEN_METEO_COOLDOWN_UNTIL = time.monotonic() + cooldown_sec
            logger.warning(f"Open-Meteo 429 rate limit for {city}; backing off for {cooldown_sec}s.")
            return cached[1] if cached else []
        resp.raise_for_status()
        data = resp.json()

        hourly = data.get("hourly", {})
        times = hourly.get("time", [])
        temps = hourly.get("temperature_2m", [])
        humidities = hourly.get("relative_humidity_2m", [])
        wind_speeds = hourly.get("wind_speed_10m", [])
        wind_dirs = hourly.get("wind_direction_10m", [])
        pressures = hourly.get("surface_pressure", [])
        precips = hourly.get("precipitation", [])

        records = []
        for i, t in enumerate(times):
            records.append(
                {
                    "time": t,
                    "temp_c": temps[i] if i < len(temps) else None,
                    "humidity_pct": humidities[i] if i < len(humidities) else None,
                    "wind_speed": wind_speeds[i] if i < len(wind_speeds) else None,
                    "wind_dir": wind_dirs[i] if i < len(wind_dirs) else None,
                    "pressure": pressures[i] if i < len(pressures) else None,
                    "precipitation": precips[i] if i < len(precips) else None,
                }
            )

        _WEATHER_HIST_CACHE[city] = (time.monotonic() + 600.0, records)
        logger.info(f"Fetched {len(records)} weather records for {city}")
        return records

    except Exception as e:
        logger.error(f"Open-Meteo API error: {e}")
        return cached[1] if cached else []


def upsert_weather(records: list[dict], city: str, db: Session) -> int:
    """Insert observed weather records (<= now UTC), skipping future forecast rows and duplicates."""
    inserted = 0
    now_naive_utc = datetime.now(timezone.utc).replace(tzinfo=None)
    for rec in records:
        try:
            dt = datetime.fromisoformat(rec["time"])
            if dt.tzinfo is not None:
                dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
            if dt > now_naive_utc:
                continue

            # Check if record exists
            existing = (
                db.query(Weather)
                .filter(Weather.city == city, Weather.recorded_at == dt)
                .first()
            )
            if existing:
                continue

            w = Weather(
                city=city,
                recorded_at=dt,
                temp_c=rec.get("temp_c"),
                humidity_pct=rec.get("humidity_pct"),
                wind_speed=rec.get("wind_speed"),
                wind_dir=rec.get("wind_dir"),
                pressure=rec.get("pressure"),
                precipitation=rec.get("precipitation"),
                is_forecast=False,
            )
            db.add(w)
            inserted += 1
        except Exception as e:
            logger.warning(f"Skipping weather record: {e}")
            continue

    db.commit()
    logger.info(f"Inserted {inserted} new weather records for {city}")
    return inserted


def get_current_weather(city: str, db: Session) -> dict | None:
    """Get the most recent observed weather record (<= now UTC, is_forecast=False) for a city."""
    now_naive_utc = datetime.now(timezone.utc).replace(tzinfo=None)
    rec = (
        db.query(Weather)
        .filter(
            Weather.city == city,
            Weather.is_forecast.is_(False),
            Weather.recorded_at <= now_naive_utc,
        )
        .order_by(Weather.recorded_at.desc())
        .first()
    )

    if not rec:
        return None

    return {
        "temp_c": rec.temp_c,
        "humidity_pct": rec.humidity_pct,
        "wind_speed": rec.wind_speed,
        "wind_dir": rec.wind_dir,
        "pressure": rec.pressure,
        "precipitation": rec.precipitation,
        "recorded_at": rec.recorded_at,
    }


def get_weather_forecast(city: str, hours_ahead: int = 72) -> list[dict]:
    """Fetch future weather forecast from Open-Meteo with short TTL cache."""
    import time

    cache_key = (city, hours_ahead)
    cached = _WEATHER_FC_CACHE.get(cache_key)
    if cached and cached[0] > time.monotonic():
        return cached[1]

    coords = CITY_COORDS.get(city, CITY_COORDS["Kolkata"])
    try:
        params: dict[str, str | int | float] = {
            "latitude": coords["lat"],
            "longitude": coords["lon"],
            "hourly": "temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,surface_pressure",
            "timezone": "UTC",
            "forecast_days": (hours_ahead // 24) + 2,
        }
        resp = requests.get(settings.open_meteo_base, params=params, timeout=4)
        resp.raise_for_status()
        data = resp.json()

        hourly = data.get("hourly", {})
        times = hourly.get("time", [])
        current_utc_hour = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0, tzinfo=None)

        result = []
        for i, t in enumerate(times):
            try:
                dt = datetime.fromisoformat(t)
                if dt.tzinfo is not None:
                    dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
                if dt < current_utc_hour:
                    continue
            except Exception:
                continue
            result.append(
                {
                    "time": t,
                    "temp_c": hourly.get("temperature_2m", [None] * len(times))[i],
                    "humidity_pct": hourly.get(
                        "relative_humidity_2m", [None] * len(times)
                    )[i],
                    "wind_speed": hourly.get("wind_speed_10m", [None] * len(times))[i],
                    "wind_dir": hourly.get("wind_direction_10m", [None] * len(times))[
                        i
                    ],
                    "pressure": hourly.get("surface_pressure", [None] * len(times))[i],
                }
            )
            if len(result) >= hours_ahead:
                break
        _WEATHER_FC_CACHE[cache_key] = (time.monotonic() + 600, result)
        return result
    except Exception as e:
        logger.error(f"Weather forecast error: {e}")
        _WEATHER_FC_CACHE[cache_key] = (time.monotonic() + 120, [])
        return []
