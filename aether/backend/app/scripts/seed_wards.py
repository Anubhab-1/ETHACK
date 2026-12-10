"""
AETHER — Seed & Geographically Anchor Municipal Ward Data.
Anchors Kolkata KMC/metro wards, Delhi MCD zones, and Mumbai BMC wards onto
real neighborhood coordinates across the urban river/road footprint rather than
an artificial rectangular grid.
"""

from __future__ import annotations

import logging
import math
import random

from sqlalchemy.orm import Session

from app.models import Ward

logger = logging.getLogger(__name__)

# Bounding box retained for external callers/calibration reference
KOLKATA_BOUNDS = {
    "lat_min": 22.44,
    "lat_max": 22.70,
    "lon_min": 88.27,
    "lon_max": 88.49,
}

# Known high-pollution zones for realistic local modifiers
HIGH_POLLUTION_AREAS = [
    {
        "name": "Howrah Industrial",
        "lat_center": 22.590,
        "lon_center": 88.295,
        "radius": 0.04,
    },
    {
        "name": "Barrackpore Industrial",
        "lat_center": 22.700,
        "lon_center": 88.380,
        "radius": 0.05,
    },
    {
        "name": "Garden Reach Port",
        "lat_center": 22.540,
        "lon_center": 88.295,
        "radius": 0.035,
    },
    {
        "name": "New Town Construction",
        "lat_center": 22.585,
        "lon_center": 88.465,
        "radius": 0.045,
    },
]

# Real geo-anchored neighborhoods spanning North, Central, South, East (Salt Lake / New Town),
# Port/Behala, and Howrah across Greater Kolkata's actual urban footprint.
KOLKATA_HUBS: list[tuple[str, float, float]] = [
    ("Shyambazar", 22.6015, 88.3735),
    ("Bagbazar", 22.6048, 88.3649),
    ("Hatibagan", 22.5960, 88.3712),
    ("Ultadanga", 22.5917, 88.3879),
    ("Belgachia", 22.6075, 88.3861),
    ("Manicktala", 22.5861, 88.3765),
    ("Phool Bagan", 22.5734, 88.3951),
    ("Narkeldanga", 22.5789, 88.3864),
    ("Amherst Street", 22.5794, 88.3688),
    ("Jorasanko", 22.5852, 88.3612),
    ("Posta", 22.5831, 88.3526),
    ("Rajabazar", 22.5762, 88.3745),
    ("BBD Bag", 22.5726, 88.3502),
    ("Esplanade", 22.5653, 88.3516),
    ("Dharmatala", 22.5642, 88.3548),
    ("Entally", 22.5647, 88.3743),
    ("Sealdah", 22.5665, 88.3698),
    ("Park Street", 22.5535, 88.3526),
    ("Camac Street", 22.5502, 88.3538),
    ("Maidan", 22.5488, 88.3426),
    ("Victoria", 22.5448, 88.3425),
    ("Elgin", 22.5382, 88.3492),
    ("Bhowanipore", 22.5364, 88.3469),
    ("Park Circus", 22.5432, 88.3682),
    ("Topsia", 22.5425, 88.3842),
    ("Tiljala", 22.5341, 88.3910),
    ("Tangra", 22.5568, 88.3888),
    ("Ballygunge", 22.5280, 88.3659),
    ("Gariahat", 22.5194, 88.3656),
    ("Ekdalia", 22.5180, 88.3705),
    ("Kalighat", 22.5204, 88.3425),
    ("Alipore", 22.5303, 88.3324),
    ("Chetla", 22.5150, 88.3372),
    ("Rashbehari", 22.5162, 88.3478),
    ("Lake Gardens", 22.5067, 88.3547),
    ("Dhakuria", 22.5076, 88.3706),
    ("Kasba", 22.5142, 88.3848),
    ("Jadavpur", 22.4989, 88.3687),
    ("Tollygunge", 22.4983, 88.3458),
    ("Regent Park", 22.4872, 88.3516),
    ("Golf Green", 22.4926, 88.3596),
    ("Naktala", 22.4754, 88.3680),
    ("Patuli", 22.4730, 88.3933),
    ("Garia", 22.4654, 88.3852),
    ("Sonarpur", 22.4442, 88.4148),
    ("Behala", 22.4955, 88.3129),
    ("Barisha", 22.4795, 88.3082),
    ("Taratala", 22.5092, 88.3025),
    ("Khidderpore", 22.5396, 88.3183),
    ("Watgunge", 22.5438, 88.3282),
    ("Garden Reach", 22.5450, 88.2932),
    ("Metiabruz", 22.5378, 88.2738),
    ("Lake Town", 22.6050, 88.4044),
    ("Kestopur", 22.5968, 88.4310),
    ("Baguiati", 22.6130, 88.4280),
    ("Teghoria", 22.6254, 88.4368),
    ("VIP Nagar", 22.5238, 88.3975),
    ("Dum Dum", 22.6258, 88.4025),
    ("Airport Zone", 22.6425, 88.4426),
    ("Salt Lake Sector III", 22.5675, 88.4125),
    ("Bidhannagar Sector V", 22.5735, 88.4331),
    ("Rajarhat New Town", 22.5890, 88.4745),
    ("Chingrighata", 22.5582, 88.4075),
    ("Anandapur", 22.5125, 88.4060),
    ("Mukundapur", 22.4902, 88.4035),
    ("Santoshpur", 22.4970, 88.3885),
    ("Howrah Station", 22.5838, 88.3426),
    ("Shibpur Howrah", 22.5665, 88.3168),
    ("Liluah Howrah", 22.6215, 88.3370),
    ("Belur", 22.6326, 88.3512),
    ("Bally", 22.6485, 88.3422),
    ("Baranagar", 22.6412, 88.3712),
    ("Dakshineswar", 22.6548, 88.3578),
    ("Kamarhati", 22.6710, 88.3745),
    ("Agarpara", 22.6838, 88.3822),
    ("Sodepur", 22.6982, 88.3885),
]

DELHI_ZONES: list[dict[str, object]] = [
    {"name": "Anand Vihar", "lat": 28.6469, "lon": 77.3161, "ind": 85},
    {"name": "ITO", "lat": 28.6289, "lon": 77.2409, "ind": 60},
    {"name": "Punjabi Bagh", "lat": 28.6720, "lon": 77.1310, "ind": 70},
    {"name": "Dwarka", "lat": 28.5821, "lon": 77.0508, "ind": 45},
    {"name": "Rohini", "lat": 28.7495, "lon": 77.0848, "ind": 55},
    {"name": "Okhla", "lat": 28.5355, "lon": 77.2726, "ind": 80},
    {"name": "Bawana", "lat": 28.7892, "lon": 77.0411, "ind": 90},
    {"name": "Jahangirpuri", "lat": 28.7338, "lon": 77.1641, "ind": 85},
    {"name": "Wazirpur", "lat": 28.6956, "lon": 77.1720, "ind": 78},
    {"name": "Shahdara", "lat": 28.6644, "lon": 77.2902, "ind": 72},
    {"name": "Connaught Place", "lat": 28.6315, "lon": 77.2167, "ind": 45},
    {"name": "Chandni Chowk", "lat": 28.6506, "lon": 77.2303, "ind": 65},
    {"name": "Karol Bagh", "lat": 28.6519, "lon": 77.1909, "ind": 62},
    {"name": "Pusa", "lat": 28.6395, "lon": 77.1463, "ind": 40},
    {"name": "Mandir Marg", "lat": 28.6364, "lon": 77.2011, "ind": 38},
    {"name": "Lodhi Road", "lat": 28.5918, "lon": 77.2273, "ind": 30},
    {"name": "RK Puram", "lat": 28.5632, "lon": 77.1869, "ind": 44},
    {"name": "Saket", "lat": 28.5246, "lon": 77.2066, "ind": 42},
    {"name": "Hauz Khas", "lat": 28.5494, "lon": 77.2001, "ind": 36},
    {"name": "Nehru Place", "lat": 28.5492, "lon": 77.2517, "ind": 54},
    {"name": "Mayur Vihar", "lat": 28.6046, "lon": 77.2945, "ind": 58},
    {"name": "Patparganj", "lat": 28.6238, "lon": 77.2872, "ind": 68},
    {"name": "Vivek Vihar", "lat": 28.6723, "lon": 77.3153, "ind": 76},
    {"name": "Sonia Vihar", "lat": 28.7105, "lon": 77.2495, "ind": 72},
    {"name": "Mundka", "lat": 28.6822, "lon": 77.0309, "ind": 86},
    {"name": "Narela", "lat": 28.8527, "lon": 77.0928, "ind": 74},
    {"name": "Najafgarh", "lat": 28.6092, "lon": 76.9798, "ind": 52},
    {"name": "Ashok Vihar", "lat": 28.6954, "lon": 77.1816, "ind": 68},
]

MUMBAI_ZONES: list[dict[str, object]] = [
    {"name": "Bandra Kurla Complex", "lat": 19.0596, "lon": 72.8656, "ind": 45},
    {"name": "Colaba", "lat": 18.9067, "lon": 72.8147, "ind": 20},
    {"name": "Dharavi", "lat": 19.0380, "lon": 72.8534, "ind": 65},
    {"name": "Govandi", "lat": 19.0697, "lon": 72.9171, "ind": 75},
    {"name": "Mulund", "lat": 19.1724, "lon": 72.9560, "ind": 50},
    {"name": "Borivali", "lat": 19.2183, "lon": 72.8564, "ind": 35},
    {"name": "Worli", "lat": 19.0176, "lon": 72.8183, "ind": 40},
    {"name": "Malad", "lat": 19.1862, "lon": 72.8481, "ind": 45},
    {"name": "Nariman Point", "lat": 18.9256, "lon": 72.8242, "ind": 24},
    {"name": "Byculla", "lat": 18.9792, "lon": 72.8336, "ind": 55},
    {"name": "Lower Parel", "lat": 18.9953, "lon": 72.8300, "ind": 48},
    {"name": "Dadar", "lat": 19.0178, "lon": 72.8478, "ind": 46},
    {"name": "Sion", "lat": 19.0434, "lon": 72.8634, "ind": 58},
    {"name": "Chembur", "lat": 19.0522, "lon": 72.9005, "ind": 72},
    {"name": "Mankhurd", "lat": 19.0485, "lon": 72.9325, "ind": 78},
    {"name": "Ghatkopar", "lat": 19.0860, "lon": 72.9080, "ind": 56},
    {"name": "Kurla", "lat": 19.0726, "lon": 72.8845, "ind": 64},
    {"name": "Vile Parle", "lat": 19.0996, "lon": 72.8439, "ind": 42},
    {"name": "Andheri East", "lat": 19.1136, "lon": 72.8697, "ind": 58},
    {"name": "Versova", "lat": 19.1310, "lon": 72.8169, "ind": 28},
    {"name": "Powai", "lat": 19.1176, "lon": 72.9060, "ind": 34},
    {"name": "Kandivali", "lat": 19.2041, "lon": 72.8517, "ind": 44},
    {"name": "Bhandup", "lat": 19.1511, "lon": 72.9372, "ind": 52},
    {"name": "Bandra West", "lat": 19.0544, "lon": 72.8322, "ind": 30},
]


def _distance_to_area(lat: float, lon: float, area: dict) -> float:
    return math.sqrt((lat - area["lat_center"]) ** 2 + (lon - area["lon_center"]) ** 2)


def _compute_industrial_score(lat: float, lon: float) -> float:
    """0-100 based on proximity to industrial zones."""
    score = 10.0
    for area in HIGH_POLLUTION_AREAS:
        dist = _distance_to_area(lat, lon, area)
        radius = float(str(area["radius"]))
        if dist < radius:
            score += (1 - dist / radius) * 60
    return min(100.0, score)


def _kolkata_ward_point(ward_no: int) -> tuple[str, float, float]:
    """Deterministically anchor Ward 1..144 onto real Greater Kolkata neighborhood hubs."""
    hub_idx = (ward_no - 1) % len(KOLKATA_HUBS)
    ring = (ward_no - 1) // len(KOLKATA_HUBS)  # 0 or 1
    hub_name, base_lat, base_lon = KOLKATA_HUBS[hub_idx]
    if ring == 0:
        lat, lon = base_lat, base_lon
    else:
        angle = ((ward_no * 137.5) % 360.0) * math.pi / 180.0
        radius = 0.0055
        lat = round(base_lat + radius * math.cos(angle), 5)
        lon = round(base_lon + radius * math.sin(angle), 5)
    return f"{hub_name} Ward {ward_no}", lat, lon


def _build_zone_ward(ward_no: int, city: str, z: dict[str, object]) -> Ward:
    elderly_percentage = round(random.uniform(5.0, 16.0), 2)
    child_percentage = round(random.uniform(4.0, 12.0), 2)
    low_income_percentage = round(random.uniform(10.0, 45.0), 2)
    svi_index = round(
        (elderly_percentage * 0.4 + child_percentage * 0.4 + low_income_percentage * 0.2) / 100.0,
        4,
    )
    return Ward(
        ward_no=ward_no,
        name=str(z["name"]),
        city=city,
        lat=float(str(z["lat"])),
        lon=float(str(z["lon"])),
        population=random.randint(100000, 480000),
        school_count=random.randint(3, 18),
        hospital_count=random.randint(1, 8),
        road_density=round(random.uniform(0.45, 0.95), 2),
        industrial_score=float(str(z["ind"])),
        construction_count=random.randint(3, 16),
        elderly_percentage=elderly_percentage,
        child_percentage=child_percentage,
        low_income_percentage=low_income_percentage,
        svi_index=svi_index,
    )


def seed_kolkata_wards(db: Session):
    """Seed 144 Kolkata wards anchored onto realistic urban neighborhood coordinates."""
    existing = db.query(Ward).filter(Ward.city == "Kolkata").count()
    if existing >= 100:
        logger.info(f"Wards already seeded ({existing} existing)")
        return existing

    random.seed(42)
    wards_created = 0
    for ward_no in range(1, 145):
        name, lat, lon = _kolkata_ward_point(ward_no)
        industrial_score = _compute_industrial_score(lat, lon)
        road_density = random.uniform(0.3, 1.0) * (0.8 + 0.4 * min(industrial_score / 100, 1))
        construction_count = max(0, int(random.gauss(3, 2)))
        population = random.randint(40000, 200000)
        school_count = max(1, int(population / 20000))
        hospital_count = max(0, int(population / 50000))
        elderly_percentage = round(random.uniform(5.0, 16.0), 2)
        child_percentage = round(random.uniform(4.0, 12.0), 2)
        low_income_percentage = round(random.uniform(10.0, 45.0), 2)
        svi_index = round(
            (elderly_percentage * 0.4 + child_percentage * 0.4 + low_income_percentage * 0.2)
            / 100.0,
            4,
        )

        ward = Ward(
            ward_no=ward_no,
            name=name,
            city="Kolkata",
            lat=lat,
            lon=lon,
            population=population,
            school_count=school_count,
            hospital_count=hospital_count,
            road_density=round(road_density, 2),
            industrial_score=round(industrial_score, 1),
            construction_count=construction_count,
            elderly_percentage=elderly_percentage,
            child_percentage=child_percentage,
            low_income_percentage=low_income_percentage,
            svi_index=svi_index,
        )
        db.add(ward)
        wards_created += 1

    db.commit()
    logger.info(f"Seeded {wards_created} geo-anchored Kolkata wards")
    return wards_created


def seed_delhi_wards(db: Session):
    """Seed 28 Delhi MCD/NCR zones at authentic geographic coordinates."""
    existing = db.query(Ward).filter(Ward.city == "Delhi").count()
    if existing >= len(DELHI_ZONES):
        return existing

    random.seed(43)
    existing_nos = {w.ward_no for w in db.query(Ward).filter(Ward.city == "Delhi").all()}
    created = 0
    for i, z in enumerate(DELHI_ZONES):
        ward_no = i + 1
        if ward_no in existing_nos:
            continue
        db.add(_build_zone_ward(ward_no, "Delhi", z))
        created += 1

    db.commit()
    logger.info(f"Seeded {created} Delhi zones")
    return created


def seed_mumbai_wards(db: Session):
    """Seed 24 Mumbai BMC zones at authentic geographic coordinates."""
    existing = db.query(Ward).filter(Ward.city == "Mumbai").count()
    if existing >= len(MUMBAI_ZONES):
        return existing

    random.seed(44)
    existing_nos = {w.ward_no for w in db.query(Ward).filter(Ward.city == "Mumbai").all()}
    created = 0
    for i, z in enumerate(MUMBAI_ZONES):
        ward_no = i + 1
        if ward_no in existing_nos:
            continue
        db.add(_build_zone_ward(ward_no, "Mumbai", z))
        created += 1

    db.commit()
    logger.info(f"Seeded {created} Mumbai zones")
    return created


def sync_realistic_ward_geography(db: Session) -> bool:
    """
    Idempotently align already-seeded DB wards to real neighborhood anchors without
    changing primary-key Ward.id rows (safe for existing foreign keys), and backfill
    missing Delhi/Mumbai zones.
    """
    changed = False

    kolkata_wards = (
        db.query(Ward).filter(Ward.city == "Kolkata").order_by(Ward.ward_no.asc()).all()
    )
    if len(kolkata_wards) >= 100:
        for w in kolkata_wards:
            if 1 <= w.ward_no <= 144:
                expected_name, expected_lat, expected_lon = _kolkata_ward_point(w.ward_no)
                if (
                    w.name != expected_name
                    or abs(w.lat - expected_lat) > 1e-4
                    or abs(w.lon - expected_lon) > 1e-4
                ):
                    w.name = expected_name
                    w.lat = expected_lat
                    w.lon = expected_lon
                    w.industrial_score = round(_compute_industrial_score(expected_lat, expected_lon), 1)
                    changed = True

    if db.query(Ward).filter(Ward.city == "Delhi").count() < len(DELHI_ZONES):
        if seed_delhi_wards(db) > 0:
            changed = True

    if db.query(Ward).filter(Ward.city == "Mumbai").count() < len(MUMBAI_ZONES):
        if seed_mumbai_wards(db) > 0:
            changed = True

    if changed:
        db.commit()
        logger.info("Synchronized realistic municipal ward coordinates & neighborhoods.")
    return changed


if __name__ == "__main__":
    from app.database import SessionLocal, create_tables

    create_tables()
    db = SessionLocal()
    n = seed_kolkata_wards(db)
    seed_delhi_wards(db)
    seed_mumbai_wards(db)
    sync_realistic_ward_geography(db)
    db.close()
    print(f"✅ Seeded & synced {n} Kolkata wards + Delhi/Mumbai zones")
