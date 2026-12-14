"""
AETHER — WAQI (World Air Quality Index) Real-Time Data Fetcher
Replaces the fake fallback data generator.

API: https://api.waqi.info
Token: Free — https://aqicn.org/api/ (instant approval)
Coverage: All CPCB stations in India, updated every hour.

Usage:
    Set WAQI_TOKEN in your .env file.
    Without a token, the system falls into honest error mode
    (shows a banner instead of silent fake data).
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

import requests
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Reading, Station
from app.utils.aqi_utils import aqi_to_category, compute_indian_aqi

logger = logging.getLogger(__name__)

# Bounding boxes for each city [lat_min, lon_min, lat_max, lon_max]
CITY_BOUNDS: dict[str, tuple[float, float, float, float]] = {
    "Kolkata": (22.40, 88.20, 22.80, 88.50),
    "Delhi": (28.40, 76.84, 28.90, 77.40),
    "Mumbai": (18.85, 72.74, 19.30, 73.02),
}

WAQI_BOUNDS_URL = "https://api.waqi.info/map/bounds/"
WAQI_SEARCH_URL = "https://api.waqi.info/search/"
WAQI_FEED_URL = "https://api.waqi.info/feed/{station}/"
OPEN_METEO_AQ_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"

# US EPA AQI breakpoints (C_low, C_high, I_low, I_high) used by WAQI iaqi sub-indices
_EPA_PM25_BP: list[tuple[float, float, int, int]] = [
    (0.0, 9.0, 0, 50),
    (9.1, 35.4, 51, 100),
    (35.5, 55.4, 101, 150),
    (55.5, 150.4, 151, 200),
    (150.5, 225.4, 201, 300),
    (225.5, 325.4, 301, 500),
]
_EPA_PM10_BP: list[tuple[float, float, int, int]] = [
    (0.0, 54.0, 0, 50),
    (55.0, 154.0, 51, 100),
    (155.0, 254.0, 101, 150),
    (255.0, 354.0, 151, 200),
    (355.0, 424.0, 201, 300),
    (425.0, 604.0, 301, 500),
]


def _epa_subindex_to_concentration(
    subindex: float, breakpoints: list[tuple[float, float, int, int]]
) -> float:
    """Invert a WAQI US-EPA AQI sub-index back to raw ug/m3 concentration."""
    if subindex <= 0:
        return 0.0
    for c_lo, c_hi, i_lo, i_hi in breakpoints:
        if subindex <= i_hi:
            conc = c_lo + ((subindex - i_lo) / max(1, i_hi - i_lo)) * (c_hi - c_lo)
            return round(max(0.0, conc), 2)
    c_lo, c_hi, i_lo, i_hi = breakpoints[-1]
    conc = c_lo + ((subindex - i_lo) / max(1, i_hi - i_lo)) * (c_hi - c_lo)
    return round(max(0.0, conc), 2)

CITY_CENTERS: dict[str, tuple[float, float]] = {
    "Kolkata": (22.5726, 88.3639),
    "Delhi": (28.6139, 77.2090),
    "Mumbai": (19.0760, 72.8777),
}


def _parse_open_meteo_current(cur: dict) -> dict[str, float | None]:
    """Parse Open-Meteo `current` air quality payload into pollutant concentrations."""
    co_ug = cur.get("carbon_monoxide")
    return {
        "pm25": float(cur["pm2_5"]) if cur.get("pm2_5") is not None else None,
        "pm10": float(cur["pm10"]) if cur.get("pm10") is not None else None,
        "no2": float(cur["nitrogen_dioxide"]) if cur.get("nitrogen_dioxide") is not None else None,
        "o3": float(cur["ozone"]) if cur.get("ozone") is not None else None,
        "so2": float(cur["sulphur_dioxide"]) if cur.get("sulphur_dioxide") is not None else None,
        "co": round(float(co_ug) / 1000.0, 3) if co_ug is not None else None,
    }


def fetch_city_open_meteo_pollutants(city: str) -> dict[str, float | None] | None:
    """
    Fetch city-level real-time pollutant concentrations from Open-Meteo Air Quality API
    (free, keyless Copernicus CAMS / atmospheric model) to fill missing WAQI map-bounds channels.
    """
    coords = CITY_CENTERS.get(city)
    if not coords:
        return None
    lat, lon = coords
    try:
        resp = requests.get(
            OPEN_METEO_AQ_URL,
            params={
                "latitude": str(lat),
                "longitude": str(lon),
                "current": "pm2_5,pm10,nitrogen_dioxide,ozone,sulphur_dioxide,carbon_monoxide",
            },
            timeout=8,
        )
        resp.raise_for_status()
        cur = resp.json().get("current") or {}
        return _parse_open_meteo_current(cur)
    except Exception as e:
        logger.debug(f"Open-Meteo AQ pollutant fetch skipped for {city}: {e}")
        return None


def fetch_stations_open_meteo_pollutants(stations: list[Station]) -> dict[int, dict[str, float | None]]:
    """
    Batch-fetch Open-Meteo Air Quality pollutant concentrations at each station's
    exact coordinates in a single HTTP request so fallback readings preserve spatial variation.
    """
    valid_stations = [s for s in stations if s.lat is not None and s.lon is not None]
    if not valid_stations:
        return {}
    try:
        resp = requests.get(
            OPEN_METEO_AQ_URL,
            params={
                "latitude": ",".join(f"{s.lat:.4f}" for s in valid_stations),
                "longitude": ",".join(f"{s.lon:.4f}" for s in valid_stations),
                "current": "pm2_5,pm10,nitrogen_dioxide,ozone,sulphur_dioxide,carbon_monoxide",
            },
            timeout=10,
        )
        resp.raise_for_status()
        payload = resp.json()
        entries = payload if isinstance(payload, list) else [payload]
        out: dict[int, dict[str, float | None]] = {}
        for st, item in zip(valid_stations, entries):
            if isinstance(item, dict) and item.get("current"):
                out[st.id] = _parse_open_meteo_current(item["current"])
        return out
    except Exception as e:
        logger.debug(f"Open-Meteo batch AQ fetch failed: {e}")
        return {}


def fetch_waqi_bounds(city: str) -> list[dict] | None:
    """
    Fetch all monitoring stations within a city's bounding box from WAQI.
    Returns a list of station dicts with AQI + pollutant data.
    Returns None on any error (caller should surface the error honestly).
    """
    settings = get_settings()
    token = settings.waqi_token

    if not token:
        logger.warning(
            "WAQI_TOKEN not set — cannot fetch real AQI data. Set WAQI_TOKEN in .env"
        )
        return None

    bounds = CITY_BOUNDS.get(city)
    if not bounds:
        logger.error(f"No bounding box defined for city: {city}")
        return None

    lat_min, lon_min, lat_max, lon_max = bounds
    latlng = f"{lat_min},{lon_min},{lat_max},{lon_max}"

    station_candidates: dict[int, dict] = {}
    any_success = False

    # 1. Bounding-box query
    try:
        resp = requests.get(
            WAQI_BOUNDS_URL,
            params={"token": token, "latlng": latlng},
            timeout=12,
        )
        resp.raise_for_status()
        data = resp.json()
        if data.get("status") == "ok":
            any_success = True
            for raw in data.get("data", []):
                uid = raw.get("uid")
                aqi_val = raw.get("aqi")
                if uid is not None and aqi_val not in (None, "-", ""):
                    station_candidates[int(uid)] = raw
    except Exception as e:
        logger.warning(f"WAQI bounds query failed for {city}: {e}")

    # 2. City-keyword search (catches live CPCB stations when map/bounds returns '-')
    try:
        s_resp = requests.get(
            WAQI_SEARCH_URL,
            params={"token": token, "keyword": city},
            timeout=12,
        )
        s_resp.raise_for_status()
        s_data = s_resp.json()
        if s_data.get("status") == "ok":
            any_success = True
            for raw in s_data.get("data", []):
                uid = raw.get("uid")
                aqi_val = raw.get("aqi")
                if uid is not None and aqi_val not in (None, "-", ""):
                    station_candidates.setdefault(int(uid), raw)
    except Exception as e:
        logger.warning(f"WAQI search query failed for {city}: {e}")

    if not any_success:
        return None

    # 3. Enrich valid stations with per-station /feed/@uid/ for real iaqi & coordinates
    uids_to_enrich = list(station_candidates.keys())[:16]
    enriched_stations: list[dict] = []

    def _fetch_feed(uid: int) -> dict | None:
        try:
            f_resp = requests.get(
                WAQI_FEED_URL.format(station=f"@{uid}"),
                params={"token": token},
                timeout=8,
            )
            f_resp.raise_for_status()
            f_data = f_resp.json()
            if f_data.get("status") == "ok" and isinstance(f_data.get("data"), dict):
                return f_data["data"]
        except Exception:
            pass
        return station_candidates.get(uid)

    if uids_to_enrich:
        from concurrent.futures import ThreadPoolExecutor

        with ThreadPoolExecutor(max_workers=6) as pool:
            for item in pool.map(_fetch_feed, uids_to_enrich):
                if item:
                    enriched_stations.append(item)

    logger.info(f"WAQI: fetched {len(enriched_stations)} valid stations for {city}")
    return enriched_stations


def parse_waqi_station(raw: dict) -> dict | None:
    """Parse a single WAQI station dict (from /map/bounds/ or /feed/@uid/) into AETHER's reading format."""
    try:
        uid = raw.get("uid") or raw.get("idx")
        station_info = raw.get("station") or {}
        city_info = raw.get("city") or {}
        name = station_info.get("name") or city_info.get("name") or f"Station-{uid}"
        lat = raw.get("lat")
        lon = raw.get("lon")
        if (lat is None or lon is None) and isinstance(city_info.get("geo"), list) and len(city_info["geo"]) >= 2:
            lat, lon = city_info["geo"][0], city_info["geo"][1]
        if (lat is None or lon is None) and isinstance(station_info.get("geo"), list) and len(station_info["geo"]) >= 2:
            lat, lon = station_info["geo"][0], station_info["geo"][1]

        aqi_val = raw.get("aqi")
        # WAQI uses "-" for unavailable
        if aqi_val == "-" or aqi_val is None or aqi_val == "":
            return None

        aqi = float(aqi_val)
        category = aqi_to_category(aqi)

        # WAQI iaqi values are US-EPA AQI sub-indices; invert PM2.5/PM10 back to raw ug/m3
        iaqi = raw.get("iaqi") or {}
        pm25_sub = float(iaqi["pm25"]["v"]) if "pm25" in iaqi and "v" in iaqi["pm25"] else None
        pm10_sub = float(iaqi["pm10"]["v"]) if "pm10" in iaqi and "v" in iaqi["pm10"] else None
        pm25 = _epa_subindex_to_concentration(pm25_sub, _EPA_PM25_BP) if pm25_sub is not None else None
        pm10 = _epa_subindex_to_concentration(pm10_sub, _EPA_PM10_BP) if pm10_sub is not None else None
        no2 = None
        so2 = None
        co = None
        o3 = None

        # Compute India CPCB NAQI from true ug/m3 particulate concentrations
        if pm25 is not None or pm10 is not None:
            cpcb_aqi, cpcb_cat = compute_indian_aqi(pm25=pm25, pm10=pm10)
            if cpcb_aqi is not None:
                aqi = cpcb_aqi
                category = cpcb_cat

        # Parse timestamp from station.time (map/bounds) or top-level time (feed)
        time_info = raw.get("time") or raw.get("station", {}).get("time") or {}
        stime: str | None = None
        if isinstance(time_info, str):
            stime = time_info
        elif isinstance(time_info, dict):
            raw_stime = time_info.get("stime") or time_info.get("iso") or time_info.get("s")
            stime = str(raw_stime) if raw_stime else None
        measured_at = None
        if stime:
            try:
                parsed_dt = datetime.fromisoformat(str(stime).replace("Z", "+00:00"))
                if parsed_dt.tzinfo is None:
                    # WAQI map/bounds stime omits offset and reports local station time (IST = UTC+05:30)
                    parsed_dt = parsed_dt.replace(tzinfo=timezone(timedelta(hours=5, minutes=30)))
                parsed_dt = parsed_dt.astimezone(timezone.utc).replace(tzinfo=None)
                measured_at = parsed_dt
            except Exception:
                measured_at = None
        if measured_at is None:
            measured_at = datetime.now(timezone.utc).replace(tzinfo=None)

        return {
            "uid": uid,
            "name": name,
            "lat": lat,
            "lon": lon,
            "aqi": aqi,
            "category": category,
            "pm25": pm25,
            "pm10": pm10,
            "no2": no2,
            "so2": so2,
            "co": co,
            "o3": o3,
            "measured_at": measured_at,
        }
    except Exception as e:
        logger.warning(f"Failed to parse WAQI station {raw.get('uid')}: {e}")
        return None


def upsert_waqi_readings(city: str, stations_raw: list[dict], db: Session) -> int:
    """
    For each parsed WAQI station:
    1. Find the nearest matching AETHER station in the DB by name or proximity.
    2. Insert a new Reading row with real measured values.
    """
    db_stations = db.query(Station).filter(Station.city == city, Station.active).all()
    if not db_stations:
        logger.warning(f"No AETHER stations in DB for {city}, skipping WAQI upsert")
        return 0

    inserted = 0
    aq_fallback: dict[str, float | None] | None = None
    aq_attempted = False

    for raw in stations_raw:
        parsed = parse_waqi_station(raw)
        if not parsed:
            continue

        # Match to nearest DB station by Haversine distance
        best_station = _find_nearest_station(parsed["lat"], parsed["lon"], db_stations)
        if best_station is None:
            continue

        # Skip duplicate (station_id, measured_at) readings
        exists = (
            db.query(Reading.id)
            .filter(
                Reading.station_id == best_station.id,
                Reading.measured_at == parsed["measured_at"],
            )
            .first()
        )
        if exists:
            continue

        missing_pollutants = any(parsed[k] is None for k in ("pm25", "pm10", "no2", "o3"))
        if missing_pollutants and not aq_attempted:
            aq_attempted = True
            aq_fallback = fetch_city_open_meteo_pollutants(city)

        enriched = False
        pollutant_vals: dict[str, float | None] = {}
        for k in ("pm25", "pm10", "no2", "so2", "co", "o3"):
            val = parsed[k]
            if val is None and aq_fallback and aq_fallback.get(k) is not None:
                val = aq_fallback[k]
                enriched = True
            pollutant_vals[k] = val

        age_mins = (datetime.now(timezone.utc).replace(tzinfo=None) - parsed["measured_at"]).total_seconds() / 60.0
        q_flag = "stale" if age_mins > 180 else ("delayed" if age_mins > 60 else "valid")
        reading = Reading(
            station_id=best_station.id,
            measured_at=parsed["measured_at"],
            pm25=pollutant_vals["pm25"],
            pm10=pollutant_vals["pm10"],
            no2=pollutant_vals["no2"],
            so2=pollutant_vals["so2"],
            co=pollutant_vals["co"],
            o3=pollutant_vals["o3"],
            aqi=parsed["aqi"],
            category=parsed["category"],
            source="waqi+open_meteo_aq" if enriched else "waqi",
            quality_flag=q_flag,
        )
        db.add(reading)
        inserted += 1

    try:
        db.commit()
        logger.info(f"WAQI: inserted {inserted} real readings for {city}")
    except Exception as e:
        db.rollback()
        logger.error(f"WAQI DB commit failed for {city}: {e}")
        return 0

    return inserted


def _find_nearest_station(lat: float, lon: float, db_stations: list) -> Station | None:
    """Find the nearest DB station to given coordinates."""
    if not lat or not lon:
        return None
    import math

    best = None
    best_dist = float("inf")
    for st in db_stations:
        if st.lat and st.lon:
            dist = math.sqrt((st.lat - lat) ** 2 + (st.lon - lon) ** 2)
            if dist < best_dist:
                best_dist = dist
                best = st
    # Only match if within ~25km (0.25 degrees ≈ 25km)
    return best if best_dist < 0.25 else None


def fetch_and_store_waqi(city: str, db: Session) -> dict:
    """
    Top-level function called by refresh_data.py and the scheduler.
    Returns a status dict for health endpoint reporting.
    """
    stations_raw = fetch_waqi_bounds(city)
    if stations_raw is None:
        return {
            "status": "error",
            "city": city,
            "reason": "no_token_or_api_error",
            "inserted": 0,
        }

    inserted = upsert_waqi_readings(city, stations_raw, db)
    return {
        "status": "ok",
        "city": city,
        "stations_fetched": len(stations_raw),
        "readings_inserted": inserted,
        "fetched_at": datetime.now(timezone.utc).isoformat(),
    }
