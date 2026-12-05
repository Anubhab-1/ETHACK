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
    """Map a numeric AQI value to its India CPCB category label."""
    if aqi is None:
        return "Unknown"
    for lo, hi, cat in AQI_CATEGORIES:
        if lo <= aqi <= hi:
            return cat
    return "Severe"


_AQI_BREAKPOINTS = {
    "pm25": [
        (0, 30, 0, 50),
        (31, 60, 51, 100),
        (61, 90, 101, 200),
        (91, 120, 201, 300),
        (121, 250, 301, 400),
        (251, 500, 401, 500),
    ],
    "pm10": [
        (0, 50, 0, 50),
        (51, 100, 51, 100),
        (101, 250, 101, 200),
        (251, 350, 201, 300),
        (351, 430, 301, 400),
        (431, 600, 401, 500),
    ],
}


def compute_sub_index(concentration: float, pollutant: str) -> Optional[float]:
    """Compute Indian AQI sub-index for a pollutant."""
    if pollutant not in _AQI_BREAKPOINTS:
        return None
    for c_lo, c_hi, i_lo, i_hi in _AQI_BREAKPOINTS[pollutant]:
        if c_lo <= concentration <= c_hi:
            return i_lo + (i_hi - i_lo) * (concentration - c_lo) / (c_hi - c_lo)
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


def idw_interpolate(
    target_lat: float,
    target_lon: float,
    points: list,
    power: float = 2.0,
    min_dist: float = 0.001,
) -> float:
    """Inverse Distance Weighted (IDW) interpolation.

    Args:
        target_lat: Target latitude.
        target_lon: Target longitude.
        points: List of (lat, lon, value) tuples.
        power: IDW power parameter (higher = more local influence).
        min_dist: Minimum distance to prevent division by zero.
    """
    if not points:
        return DEFAULT_AQI

    total_weight = 0.0
    weighted_sum = 0.0

    for lat, lon, value in points:
        dist = math.sqrt((lat - target_lat) ** 2 + (lon - target_lon) ** 2)
        w = 1.0 / max(dist**power, min_dist**power)
        total_weight += w
        weighted_sum += w * value

    if total_weight == 0:
        return DEFAULT_AQI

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
