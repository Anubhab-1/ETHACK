"""
AETHER -- AQI Utility Functions
Single source of truth for AQI constants and interpolation helpers.

Replaces duplicate definitions in api/aqi.py and api/advisory.py.
"""

from __future__ import annotations

import math
from typing import Optional

# India CPCB AQI category breakpoints
AQI_CATEGORIES: list = [
    (0, 50, "Good"),
    (51, 100, "Satisfactory"),
    (101, 200, "Moderate"),
    (201, 300, "Poor"),
    (301, 400, "Very Poor"),
    (401, 500, "Severe"),
]

# Default fallback AQI when no station data is available
DEFAULT_AQI: float = 150.0

# Compass bearings for wind direction labels
_COMPASS = [
    "N",
    "NNE",
    "NE",
    "ENE",
    "E",
    "ESE",
    "SE",
    "SSE",
    "S",
    "SSW",
    "SW",
    "WSW",
    "W",
    "WNW",
    "NW",
    "NNW",
]


def aqi_to_category(aqi: Optional[float]) -> str:
    """Map a numeric AQI value to its India CPCB category label (continuous, gap-free)."""
    if aqi is None:
        return "Unknown"
    if aqi <= 50:
        return "Good"
    if aqi <= 100:
        return "Satisfactory"
    if aqi <= 200:
        return "Moderate"
    if aqi <= 300:
        return "Poor"
    if aqi <= 400:
        return "Very Poor"
    return "Severe"


# Continuous India CPCB NAQI pollutant breakpoints: (c_lo, c_hi, i_lo, i_hi)
_AQI_BREAKPOINTS = {
    "pm25": [
        (0.0, 30.0, 0.0, 50.0),
        (30.0, 60.0, 50.0, 100.0),
        (60.0, 90.0, 100.0, 200.0),
        (90.0, 120.0, 200.0, 300.0),
        (120.0, 250.0, 300.0, 400.0),
        (250.0, 500.0, 400.0, 500.0),
    ],
    "pm10": [
        (0.0, 50.0, 0.0, 50.0),
        (50.0, 100.0, 50.0, 100.0),
        (100.0, 250.0, 100.0, 200.0),
        (250.0, 350.0, 200.0, 300.0),
        (350.0, 430.0, 300.0, 400.0),
        (430.0, 600.0, 400.0, 500.0),
    ],
    "no2": [
        (0.0, 40.0, 0.0, 50.0),
        (40.0, 80.0, 50.0, 100.0),
        (80.0, 180.0, 100.0, 200.0),
        (180.0, 280.0, 200.0, 300.0),
        (280.0, 400.0, 300.0, 400.0),
        (400.0, 800.0, 400.0, 500.0),
    ],
    "so2": [
        (0.0, 40.0, 0.0, 50.0),
        (40.0, 80.0, 50.0, 100.0),
        (80.0, 380.0, 100.0, 200.0),
        (380.0, 800.0, 200.0, 300.0),
        (800.0, 1600.0, 300.0, 400.0),
        (1600.0, 2400.0, 400.0, 500.0),
    ],
    "co": [
        (0.0, 1.0, 0.0, 50.0),
        (1.0, 2.0, 50.0, 100.0),
        (2.0, 10.0, 100.0, 200.0),
        (10.0, 17.0, 200.0, 300.0),
        (17.0, 34.0, 300.0, 400.0),
        (34.0, 68.0, 400.0, 500.0),
    ],
    "o3": [
        (0.0, 50.0, 0.0, 50.0),
        (50.0, 100.0, 50.0, 100.0),
        (100.0, 168.0, 100.0, 200.0),
        (168.0, 208.0, 200.0, 300.0),
        (208.0, 748.0, 300.0, 400.0),
        (748.0, 1000.0, 400.0, 500.0),
    ],
}


def compute_sub_index(concentration: float, pollutant: str) -> Optional[float]:
    """Compute Indian CPCB AQI sub-index for a pollutant."""
    if pollutant not in _AQI_BREAKPOINTS:
        return None
    val = max(0.0, float(concentration))
    for c_lo, c_hi, i_lo, i_hi in _AQI_BREAKPOINTS[pollutant]:
        if c_lo <= val <= c_hi:
            return i_lo + (i_hi - i_lo) * (val - c_lo) / (c_hi - c_lo)
    return 500.0


def compute_aqi(pm25: Optional[float], pm10: Optional[float]) -> tuple[Optional[float], Optional[str]]:
    """Compute overall AQI as max of PM2.5 / PM10 sub-indices."""
    sub_indices = []
    if pm25 is not None:
        si = compute_sub_index(pm25, "pm25")
        if si is not None:
            sub_indices.append(si)
    if pm10 is not None:
        si = compute_sub_index(pm10, "pm10")
        if si is not None:
            sub_indices.append(si)
    if not sub_indices:
        return None, None
    aqi = max(sub_indices)
    return round(aqi, 1), aqi_to_category(aqi)


def compute_indian_aqi(
    pm25: Optional[float] = None,
    pm10: Optional[float] = None,
    no2: Optional[float] = None,
    so2: Optional[float] = None,
    co: Optional[float] = None,
    o3: Optional[float] = None,
) -> tuple[Optional[float], str]:
    """Compute Indian CPCB AQI across all available NAQI pollutants."""
    sub_indices = []
    for pollutant, val in (
        ("pm25", pm25),
        ("pm10", pm10),
        ("no2", no2),
        ("so2", so2),
        ("co", co),
        ("o3", o3),
    ):
        if val is not None:
            si = compute_sub_index(val, pollutant)
            if si is not None:
                sub_indices.append(si)
    if not sub_indices:
        return None, "Unknown"
    aqi = round(max(sub_indices), 1)
    return aqi, aqi_to_category(aqi)


def idw_interpolate(
    target_lat: float,
    target_lon: float,
    points: list,
    power: float = 2.0,
    min_dist: float = 0.1,
) -> Optional[float]:
    """Inverse Distance Weighted (IDW) interpolation using Haversine distance (km)."""
    if not points:
        return None

    total_weight = 0.0
    weighted_sum = 0.0

    for lat, lon, value in points:
        dist_km = haversine_km(lat, lon, target_lat, target_lon)
        w = 1.0 / max(dist_km**power, min_dist**power)
        total_weight += w
        weighted_sum += w * value

    if total_weight == 0:
        return None

    return round(weighted_sum / total_weight, 1)


def wind_dir_to_compass(wind_dir: float) -> str:
    """Convert a wind direction in degrees to a compass label."""
    idx = int((wind_dir / 22.5) + 0.5) % 16
    return _COMPASS[idx]


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Compute great-circle distance between two coordinates in kilometres."""
    r = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = (
        math.sin(dphi / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    )
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
