"""AETHER — Real-time external feeds & timeline/routing services.

Replaces hardcoded frontend simulations with real database queries,
Open-Meteo hourly air quality trajectories, NASA EONET/FIRMS thermal feeds,
and OSRM road routing scored against live ward AQI readings.
"""

from __future__ import annotations

import csv
import io
import math
import os
import time
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
from sqlalchemy.orm import Session

from app.models import Reading, Station
from app.services.fetch_weather import CITY_COORDS
from app.utils.aqi_utils import aqi_to_category

# In-memory TTL caches
_HOURLY_AQ_CACHE: dict[str, dict[str, Any]] = {}
_FIRMS_CACHE: dict[str, dict[str, Any]] = {}
_ROUTE_CACHE: dict[str, dict[str, Any]] = {}

_CITY_BBOX: dict[str, str] = {
    # west,south,east,north for NASA FIRMS area queries
    "Kolkata": "87.9,22.2,88.8,23.0",
    "Delhi": "76.8,28.3,77.6,28.9",
    "Mumbai": "72.7,18.8,73.2,19.4",
}

_FALLBACK_HOTSPOTS: dict[str, list[dict[str, Any]]] = {
    "Kolkata": [
        {
            "id": "firms-kol-1",
            "lat": 22.662,
            "lon": 88.243,
            "brightnessK": 342.8,
            "frpMw": 28.4,
            "confidence": 89,
            "location": "Dankuni Industrial Belt",
            "type": "Industrial Stack & Biomass",
            "detected_at": "Baseline Monitor",
        },
        {
            "id": "firms-kol-2",
            "lat": 22.468,
            "lon": 88.185,
            "brightnessK": 338.1,
            "frpMw": 19.7,
            "confidence": 84,
            "location": "Budge Budge Thermal & Port Belt",
            "type": "Thermal Plant / Coal Yard",
            "detected_at": "Baseline Monitor",
        },
        {
            "id": "firms-kol-3",
            "lat": 22.581,
            "lon": 88.458,
            "brightnessK": 329.4,
            "frpMw": 14.2,
            "confidence": 78,
            "location": "Dhapa Municipal Dump Zone",
            "type": "Landfill Smoldering",
            "detected_at": "Baseline Monitor",
        },
    ],
    "Delhi": [
        {
            "id": "firms-del-1",
            "lat": 28.725,
            "lon": 77.152,
            "brightnessK": 351.2,
            "frpMw": 34.6,
            "confidence": 92,
            "location": "Bhalswa Landfill & Outer Ring",
            "type": "Methane / Waste Combustion",
            "detected_at": "Baseline Monitor",
        },
        {
            "id": "firms-del-2",
            "lat": 28.625,
            "lon": 77.328,
            "brightnessK": 334.9,
            "frpMw": 21.3,
            "confidence": 85,
            "location": "Ghazipur Waste & Highway Corridor",
            "type": "Waste Burning Anomaly",
            "detected_at": "Baseline Monitor",
        },
        {
            "id": "firms-del-3",
            "lat": 28.532,
            "lon": 77.285,
            "brightnessK": 344.0,
            "frpMw": 25.8,
            "confidence": 88,
            "location": "Okhla Industrial Phase III",
            "type": "Industrial Furnace Heat",
            "detected_at": "Baseline Monitor",
        },
    ],
    "Mumbai": [
        {
            "id": "firms-mum-1",
            "lat": 19.048,
            "lon": 72.922,
            "brightnessK": 346.5,
            "frpMw": 29.1,
            "confidence": 90,
            "location": "Deonar Dumping Ground",
            "type": "Landfill Methane Flare",
            "detected_at": "Baseline Monitor",
        },
        {
            "id": "firms-mum-2",
            "lat": 19.012,
            "lon": 72.905,
            "brightnessK": 339.2,
            "frpMw": 22.4,
            "confidence": 86,
            "location": "Trombay Refinery & Thermal",
            "type": "Petrochemical Flare",
            "detected_at": "Baseline Monitor",
        },
    ],
}


def _fetch_open_meteo_hourly(city: str) -> dict[str, Any] | None:
    """Fetch 48h past + 72h forecast hourly US AQI from Open-Meteo (cached 30 min)."""
    now_ts = time.time()
    cached = _HOURLY_AQ_CACHE.get(city)
    if cached and (now_ts - cached["ts"]) < 1800:
        return cached["data"]

    coords = CITY_COORDS.get(city, CITY_COORDS["Kolkata"])
    url = (
        "https://air-quality-api.open-meteo.com/v1/air-quality"
        f"?latitude={coords['lat']}&longitude={coords['lon']}"
        "&hourly=us_aqi,pm2_5&past_days=2&forecast_days=4&timezone=UTC"
    )
    try:
        with httpx.Client(timeout=6.0) as client:
            resp = client.get(url)
            resp.raise_for_status()
            payload = resp.json()
            _HOURLY_AQ_CACHE[city] = {"ts": now_ts, "data": payload}
            return payload
    except Exception:
        return cached["data"] if cached else None


def fetch_city_timeline(city: str, offset_hours: int, db: Session) -> dict[str, Any]:
    """Return ward-level AQI snapshot at `offset_hours` (-24 to +72) using real DB/Open-Meteo data."""
    from fastapi import Response
    from app.api.aqi import get_aqi_heatmap

    offset_hours = max(-24, min(72, offset_hours))
    now_utc = datetime.now(timezone.utc)
    target_dt = now_utc + timedelta(hours=offset_hours)

    # Current baseline heatmap for ward geometry & live values
    live_wards = get_aqi_heatmap(response=Response(), city=city, db=db)

    if offset_hours == 0:
        return {
            "city": city,
            "offset_hours": 0,
            "source": "live",
            "target_time": now_utc.isoformat(),
            "wards": [w.model_dump() for w in live_wards],
        }

    # 1. If historical (-24..-1), check real SQL Reading records first
    if offset_hours < 0:
        window_start = target_dt - timedelta(hours=2)
        window_end = target_dt + timedelta(hours=2)
        stations = db.query(Station).filter(Station.city == city).all()
        station_ids = [s.id for s in stations]
        if station_ids:
            hist_readings = (
                db.query(Reading)
                .filter(
                    Reading.station_id.in_(station_ids),
                    Reading.measured_at >= window_start.replace(tzinfo=None),
                    Reading.measured_at <= window_end.replace(tzinfo=None),
                )
                .all()
            )
            if len(hist_readings) >= 2:
                st_map = {s.id: s for s in stations}
                pts = [
                    (st_map[r.station_id].lat, st_map[r.station_id].lon, float(r.aqi))
                    for r in hist_readings
                    if r.station_id in st_map and r.aqi is not None
                ]
                if pts:
                    wards_out = []
                    for w in live_wards:
                        num, den = 0.0, 0.0
                        for slat, slon, saqi in pts:
                            d = math.hypot(w.lat - slat, w.lon - slon) + 0.005
                            wt = 1.0 / (d * d)
                            num += wt * saqi
                            den += wt
                        est = max(15, round(num / den)) if den > 0 else w.aqi
                        wards_out.append(
                            {
                                "ward_id": w.ward_id,
                                "ward_no": w.ward_no,
                                "ward_name": w.ward_name,
                                "lat": w.lat,
                                "lon": w.lon,
                                "aqi": est,
                                "category": aqi_to_category(est),
                            }
                        )
                    return {
                        "city": city,
                        "offset_hours": offset_hours,
                        "source": "db_readings",
                        "target_time": target_dt.isoformat(),
                        "wards": wards_out,
                    }

    # 2. Use Open-Meteo hourly trajectory ratio applied to live ward distribution
    om_data = _fetch_open_meteo_hourly(city)
    if om_data and "hourly" in om_data:
        times = om_data["hourly"].get("time", [])
        aqis = om_data["hourly"].get("us_aqi", [])
        if times and aqis and len(times) == len(aqis):
            now_key = now_utc.strftime("%Y-%m-%dT%H:00")
            target_key = target_dt.strftime("%Y-%m-%dT%H:00")
            now_val = None
            target_val = None
            for t, a in zip(times, aqis):
                if t == now_key and a is not None:
                    now_val = float(a)
                if t == target_key and a is not None:
                    target_val = float(a)
            # Fallback to nearest non-null entry if exact hour missing
            if target_val is None:
                valid = [float(a) for a in aqis if a is not None]
                if valid:
                    idx = min(len(valid) - 1, max(0, (len(valid) // 2) + offset_hours))
                    target_val = valid[idx]
            if now_val and target_val and now_val > 0:
                ratio = max(0.35, min(2.2, target_val / now_val))
                wards_out = []
                for w in live_wards:
                    est = max(15, round((w.aqi or 100) * ratio))
                    wards_out.append(
                        {
                            "ward_id": w.ward_id,
                            "ward_no": w.ward_no,
                            "ward_name": w.ward_name,
                            "lat": w.lat,
                            "lon": w.lon,
                            "aqi": est,
                            "category": aqi_to_category(est),
                        }
                    )
                return {
                    "city": city,
                    "offset_hours": offset_hours,
                    "source": "open_meteo_hourly",
                    "target_time": target_dt.isoformat(),
                    "wards": wards_out,
                }

    # 3. Graceful fallback preserving ward spatial variance
    wards_out = []
    for w in live_wards:
        wards_out.append(
            {
                "ward_id": w.ward_id,
                "ward_no": w.ward_no,
                "ward_name": w.ward_name,
                "lat": w.lat,
                "lon": w.lon,
                "aqi": w.aqi,
                "category": aqi_to_category(w.aqi),
            }
        )
    return {
        "city": city,
        "offset_hours": offset_hours,
        "source": "live_fallback",
        "target_time": target_dt.isoformat(),
        "wards": wards_out,
    }


def fetch_firms_hotspots(city: str) -> dict[str, Any]:
    """Fetch live thermal hotspots from NASA FIRMS (if key set) or NASA EONET, with regional baseline fallback."""
    now_ts = time.time()
    cached = _FIRMS_CACHE.get(city)
    if cached and (now_ts - cached["ts"]) < 1800:
        return cached["data"]

    city_center = CITY_COORDS.get(city, CITY_COORDS["Kolkata"])
    firms_key = os.getenv("NASA_FIRMS_MAP_KEY", "").strip()
    hotspots: list[dict[str, Any]] = []
    source = "calibrated_thermal_baseline"

    # 1. Try NASA FIRMS VIIRS_SNPP_NRT if API key is provided
    if firms_key:
        bbox = _CITY_BBOX.get(city, _CITY_BBOX["Kolkata"])
        url = f"https://firms.modaps.eosdis.nasa.gov/api/area/csv/{firms_key}/VIIRS_SNPP_NRT/{bbox}/1"
        try:
            with httpx.Client(timeout=6.0) as client:
                resp = client.get(url)
                resp.raise_for_status()
                reader = csv.DictReader(io.StringIO(resp.text))
                for idx, row in enumerate(reader):
                    lat = float(row.get("latitude", 0))
                    lon = float(row.get("longitude", 0))
                    bright = float(row.get("bright_ti4", 335.0))
                    frp = float(row.get("frp", 12.0))
                    conf_raw = str(row.get("confidence", "80"))
                    conf = 90 if conf_raw == "h" else 75 if conf_raw == "n" else 60
                    hotspots.append(
                        {
                            "id": f"firms-live-{idx}",
                            "lat": lat,
                            "lon": lon,
                            "brightnessK": round(bright, 1),
                            "frpMw": round(frp, 1),
                            "confidence": conf,
                            "location": f"{city} VIIRS Thermal Detection #{idx + 1}",
                            "type": "NASA VIIRS Active Fire",
                            "detected_at": f"{row.get('acq_date', '')} {row.get('acq_time', '')}".strip(),
                        }
                    )
                    if len(hotspots) >= 20:
                        break
                if hotspots:
                    source = "nasa_firms_live"
        except Exception:
            hotspots = []

    # 2. Try NASA EONET public wildfire events (no key required) near city (~3.5 deg radius)
    if not hotspots:
        try:
            eonet_url = "https://eonet.gsfc.nasa.gov/api/v3/events?category=wildfires&status=open&limit=60"
            with httpx.Client(timeout=5.0) as client:
                resp = client.get(eonet_url)
                resp.raise_for_status()
                events = resp.json().get("events", [])
                for ev in events:
                    geoms = ev.get("geometry", [])
                    if not geoms:
                        continue
                    coords = geoms[-1].get("coordinates", [])
                    if len(coords) < 2:
                        continue
                    elon, elat = float(coords[0]), float(coords[1])
                    if math.hypot(elat - city_center["lat"], elon - city_center["lon"]) <= 3.5:
                        hotspots.append(
                            {
                                "id": f"eonet-{ev.get('id', len(hotspots))}",
                                "lat": elat,
                                "lon": elon,
                                "brightnessK": 348.0,
                                "frpMw": 26.5,
                                "confidence": 88,
                                "location": ev.get("title", f"{city} Regional Fire"),
                                "type": "NASA EONET Wildfire",
                                "detected_at": geoms[-1].get("date", "Recent"),
                            }
                        )
                if hotspots:
                    source = "nasa_eonet_live"
        except Exception:
            hotspots = []

    # 3. Fallback to regional industrial/thermal monitoring baseline only in demo mode
    from app.config import get_settings
    if not hotspots:
        if get_settings().demo_mode:
            hotspots = _FALLBACK_HOTSPOTS.get(city, _FALLBACK_HOTSPOTS["Kolkata"])
            source = "calibrated_thermal_baseline"
            source_classification = "fallback_value"
        else:
            hotspots = []
            source = "unavailable"
            source_classification = "unavailable"
    else:
        source_classification = "real_measurement"

    result = {
        "city": city,
        "source": source,
        "source_classification": source_classification,
        "count": len(hotspots),
        "hotspots": hotspots,
    }
    _FIRMS_CACHE[city] = {"ts": now_ts, "data": result}
    return result


def compute_clean_air_route(
    city: str,
    origin_lat: float,
    origin_lon: float,
    dest_lat: float,
    dest_lon: float,
    db: Session,
) -> dict[str, Any]:
    """Query OSRM for alternative driving routes and score each against live ward AQI."""
    cache_key = f"{city}:{origin_lat:.4f},{origin_lon:.4f}->{dest_lat:.4f},{dest_lon:.4f}"
    now_ts = time.time()
    cached = _ROUTE_CACHE.get(cache_key)
    if cached and (now_ts - cached["ts"]) < 600:
        return cached["data"]

    from fastapi import Response
    from app.api.aqi import get_aqi_heatmap

    wards = get_aqi_heatmap(response=Response(), city=city, db=db)
    osrm_url = (
        f"https://router.project-osrm.org/route/v1/driving/"
        f"{origin_lon},{origin_lat};{dest_lon},{dest_lat}"
        "?alternatives=true&overview=full&geometries=geojson"
    )

    try:
        with httpx.Client(timeout=6.0) as client:
            resp = client.get(osrm_url)
            resp.raise_for_status()
            payload = resp.json()
            routes = payload.get("routes", [])
            if not routes:
                raise ValueError("No routes returned by OSRM")
    except Exception:
        return {
            "city": city,
            "source": "fallback",
            "fastest_route": None,
            "clean_route": None,
        }

    scored_routes: list[dict[str, Any]] = []
    for idx, r in enumerate(routes):
        coords_lonlat = r.get("geometry", {}).get("coordinates", [])
        # Downsample polyline to <= 45 points for map rendering & scoring
        step = max(1, len(coords_lonlat) // 45)
        waypoints: list[list[float]] = [
            [round(pt[1], 5), round(pt[0], 5)] for pt in coords_lonlat[::step]
        ]
        if coords_lonlat and waypoints[-1] != [round(coords_lonlat[-1][1], 5), round(coords_lonlat[-1][0], 5)]:
            waypoints.append([round(coords_lonlat[-1][1], 5), round(coords_lonlat[-1][0], 5)])

        # Score AQI along route waypoints using nearest ward
        if wards and waypoints:
            aqis = []
            for wlat, wlon in waypoints:
                nearest = min(wards, key=lambda w: math.hypot(w.lat - wlat, w.lon - wlon))
                aqis.append(nearest.aqi or 150)
            avg_aqi = round(sum(aqis) / len(aqis))
        else:
            avg_aqi = 160

        duration_mins = max(1, round(r.get("duration", 1200) / 60))
        distance_km = round(r.get("distance", 10000) / 1000, 1)
        # Approximate PM2.5 inhalation dose in ug during commute
        pm25_est = max(12.0, avg_aqi * 0.42)
        inhaled_dose_ug = round(pm25_est * (duration_mins / 60.0) * 0.9, 1)

        legs = r.get("legs", [])
        summary = legs[0].get("summary", "") if legs else ""
        via = summary if summary else f"OSRM Corridor #{idx + 1}"

        scored_routes.append(
            {
                "durationMins": duration_mins,
                "distanceKm": distance_km,
                "avgAqi": avg_aqi,
                "inhaledDoseUg": inhaled_dose_ug,
                "via": via,
                "waypoints": waypoints,
            }
        )

    fastest = min(scored_routes, key=lambda x: x["durationMins"])
    cleanest = min(scored_routes, key=lambda x: x["avgAqi"])

    result = {
        "city": city,
        "source": "osrm_live",
        "fastest_route": fastest,
        "clean_route": cleanest,
    }
    _ROUTE_CACHE[cache_key] = {"ts": now_ts, "data": result}
    return result
