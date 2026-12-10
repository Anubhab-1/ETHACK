"""AETHER — CLI Bootstrap Script for initial DB seeding & Knowledge Graph setup.

Usage:
    python -m app.scripts.bootstrap
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone

from app.config import get_settings
from app.database import SessionLocal, create_tables
from app.models import CitizenReport, Station, Ward

logger = logging.getLogger(__name__)


def run_bootstrap(include_mock_reports: bool | None = None) -> None:
    """Seed stations, wards, Knowledge Graph, and (in non-prod) initial citizen reports."""
    settings = get_settings()
    is_prod = (settings.app_env or "").lower() == "production"
    if include_mock_reports is None:
        include_mock_reports = bool(settings.demo_mode) and not is_prod
    if is_prod:
        include_mock_reports = False

    if not is_prod:
        create_tables()

    db = SessionLocal()
    try:
        if db.query(Station).count() == 0:
            logger.info("Seeding stations and wards...")
            from app.scripts.seed_stations import seed_all_stations
            from app.scripts.seed_wards import (
                seed_delhi_wards,
                seed_kolkata_wards,
                seed_mumbai_wards,
            )

            seed_all_stations(db)
            seed_kolkata_wards(db)
            seed_delhi_wards(db)
            seed_mumbai_wards(db)
        else:
            from app.scripts.seed_wards import sync_realistic_ward_geography

            sync_realistic_ward_geography(db)

        if include_mock_reports and db.query(CitizenReport).count() == 0:
            logger.info("Seeding initial dev citizen reports...")
            kolkata_wards = db.query(Ward).filter(Ward.city == "Kolkata").limit(5).all()
            delhi_wards = db.query(Ward).filter(Ward.city == "Delhi").limit(2).all()
            mumbai_wards = db.query(Ward).filter(Ward.city == "Mumbai").limit(2).all()

            reports = []
            if len(kolkata_wards) >= 3:
                reports.extend(
                    [
                        CitizenReport(
                            ward_id=kolkata_wards[0].id,
                            city="Kolkata",
                            reporter_name="Debasish S.",
                            report_type="garbage_burning",
                            description="Thick black smoke from garbage dump burning near Sector V park.",
                            severity="high",
                            lat=kolkata_wards[0].lat + 0.001,
                            lon=kolkata_wards[0].lon - 0.001,
                            status="pending",
                            upvote_count=4,
                            created_at=datetime.now(timezone.utc),
                        ),
                        CitizenReport(
                            ward_id=kolkata_wards[1].id,
                            city="Kolkata",
                            reporter_name="Ananya R.",
                            report_type="construction_dust",
                            description="Uncovered demolition site near metro corridor.",
                            severity="medium",
                            lat=kolkata_wards[1].lat - 0.0005,
                            lon=kolkata_wards[1].lon + 0.0005,
                            status="pending",
                            upvote_count=2,
                            created_at=datetime.now(timezone.utc),
                        ),
                        CitizenReport(
                            ward_id=kolkata_wards[2].id,
                            city="Kolkata",
                            reporter_name="Sanjay M.",
                            report_type="vehicle_emissions",
                            description="Heavy diesel smoke from commercial freight corridor.",
                            severity="low",
                            lat=kolkata_wards[2].lat + 0.0008,
                            lon=kolkata_wards[2].lon + 0.0002,
                            status="verified",
                            upvote_count=6,
                            created_at=datetime.now(timezone.utc),
                        ),
                    ]
                )
            if delhi_wards:
                reports.append(
                    CitizenReport(
                        ward_id=delhi_wards[0].id,
                        city="Delhi",
                        reporter_name="Preeti G.",
                        report_type="garbage_burning",
                        description="Biomass burning on roadside in Anand Vihar block.",
                        severity="high",
                        lat=delhi_wards[0].lat + 0.0012,
                        lon=delhi_wards[0].lon - 0.0008,
                        status="pending",
                        upvote_count=3,
                        created_at=datetime.now(timezone.utc),
                    )
                )
            if mumbai_wards:
                reports.append(
                    CitizenReport(
                        ward_id=mumbai_wards[0].id,
                        city="Mumbai",
                        reporter_name="Vikram A.",
                        report_type="industrial_smoke",
                        description="Chemical fumes in Chembur industrial zone.",
                        severity="high",
                        lat=mumbai_wards[0].lat - 0.0015,
                        lon=mumbai_wards[0].lon + 0.001,
                        status="pending",
                        upvote_count=8,
                        created_at=datetime.now(timezone.utc),
                    )
                )
            if reports:
                db.add_all(reports)
                db.commit()

        from app.services.knowledge_graph import seed_knowledge_graph

        seed_knowledge_graph(db=db, city="Kolkata")
        logger.info("Bootstrap complete.")
    finally:
        db.close()


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    run_bootstrap()
