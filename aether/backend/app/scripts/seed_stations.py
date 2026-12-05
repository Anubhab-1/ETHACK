"""
AETHER — Seed all CPCB stations for Kolkata, Delhi, Mumbai.
"""

from __future__ import annotations

import logging

from sqlalchemy.orm import Session

from app.models import Station

logger = logging.getLogger(__name__)


def _get_city_station_defaults(city: str) -> list[dict]:
    """Return known CPCB station coordinates per city."""
    stations = {
        "Kolkata": [
            {"name": "Rabindra Bharati University", "lat": 22.5974, "lon": 88.3694, "local_modifier": 20},
            {"name": "Victoria Memorial", "lat": 22.5448, "lon": 88.3426, "local_modifier": 5},
            {"name": "Fort William", "lat": 22.5587, "lon": 88.3394, "local_modifier": -5},
            {"name": "Jadavpur", "lat": 22.4975, "lon": 88.3714, "local_modifier": 10},
            {"name": "Bidhannagar", "lat": 22.5834, "lon": 88.4323, "local_modifier": -10},
            {"name": "Howrah", "lat": 22.5958, "lon": 88.2636, "local_modifier": 35},
            {"name": "Ballygunge", "lat": 22.5266, "lon": 88.3670, "local_modifier": 15},
            {"name": "Barrackpore", "lat": 22.7620, "lon": 88.3806, "local_modifier": 25},
            {"name": "Durgapur", "lat": 23.5204, "lon": 87.3119, "local_modifier": 60},
            {"name": "Asansol", "lat": 23.6840, "lon": 86.9658, "local_modifier": 55},
        ],
        "Delhi": [
            {"name": "Anand Vihar", "lat": 28.6469, "lon": 77.3161, "local_modifier": 80},
            {"name": "ITO", "lat": 28.6289, "lon": 77.2409, "local_modifier": 60},
            {"name": "Punjabi Bagh", "lat": 28.6720, "lon": 77.1310, "local_modifier": 70},
            {"name": "RK Puram", "lat": 28.5633, "lon": 77.1734, "local_modifier": 50},
            {"name": "Dwarka", "lat": 28.5821, "lon": 77.0508, "local_modifier": 55},
            {"name": "Okhla", "lat": 28.5355, "lon": 77.2726, "local_modifier": 75},
            {"name": "Bawana", "lat": 28.7892, "lon": 77.0411, "local_modifier": 90},
            {"name": "Jahangirpuri", "lat": 28.7338, "lon": 77.1641, "local_modifier": 85},
        ],
        "Mumbai": [
            {"name": "Bandra Kurla", "lat": 19.0596, "lon": 72.8656, "local_modifier": 20},
            {"name": "Colaba", "lat": 18.9067, "lon": 72.8147, "local_modifier": -10},
            {"name": "Worli", "lat": 19.0176, "lon": 72.8183, "local_modifier": 15},
            {"name": "Sion", "lat": 19.0390, "lon": 72.8619, "local_modifier": 30},
            {"name": "Navi Mumbai", "lat": 19.0330, "lon": 73.0297, "local_modifier": 10},
            {"name": "Borivali", "lat": 19.2183, "lon": 72.8564, "local_modifier": -5},
        ],
    }
    return stations.get(city, [])

CITY_STATIONS = {
    "Kolkata": _get_city_station_defaults("Kolkata"),
    "Delhi": _get_city_station_defaults("Delhi"),
    "Mumbai": _get_city_station_defaults("Mumbai"),
}


def seed_all_stations(db: Session):
    """Seed all CPCB stations if not already present."""
    total = 0
    for city, stations in CITY_STATIONS.items():
        for i, s in enumerate(stations):
            code = f"{city[:3].upper()}-{i + 1:03d}"
            existing = db.query(Station).filter(Station.station_code == code).first()
            if not existing:
                station = Station(
                    station_code=code,
                    name=s["name"],
                    lat=s["lat"],
                    lon=s["lon"],
                    city=city,
                    active=True,
                )
                db.add(station)
                total += 1

    db.commit()
    logger.info(f"Seeded {total} stations")
    return total


if __name__ == "__main__":
    from app.database import SessionLocal, create_tables

    create_tables()
    db = SessionLocal()
    seed_all_stations(db)
    db.close()
    print("✅ Stations seeded successfully")
