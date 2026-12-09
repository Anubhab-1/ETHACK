"""initial_schema

Revision ID: 75ed2bf50756
Revises: 
Create Date: 2026-12-03 23:51:39.110403

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '75ed2bf50756'
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    existing = set(sa.inspect(bind).get_table_names())

    if "wards" not in existing:
        op.create_table(
            "wards",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("ward_no", sa.Integer(), nullable=False),
            sa.Column("name", sa.String(length=200), nullable=False),
            sa.Column("city", sa.String(length=100), nullable=False),
            sa.Column("lat", sa.Float(), nullable=False),
            sa.Column("lon", sa.Float(), nullable=False),
            sa.Column("population", sa.Integer(), nullable=True),
            sa.Column("school_count", sa.Integer(), nullable=False),
            sa.Column("hospital_count", sa.Integer(), nullable=False),
            sa.Column("road_density", sa.Float(), nullable=False),
            sa.Column("industrial_score", sa.Float(), nullable=False),
            sa.Column("construction_count", sa.Integer(), nullable=False),
            sa.Column("geojson", sa.Text(), nullable=True),
            sa.Column("elderly_percentage", sa.Float(), nullable=False),
            sa.Column("child_percentage", sa.Float(), nullable=False),
            sa.Column("low_income_percentage", sa.Float(), nullable=False),
            sa.Column("svi_index", sa.Float(), nullable=False),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_wards_ward_no", "wards", ["ward_no"], unique=False)
        op.create_index("ix_wards_city", "wards", ["city"], unique=False)

    if "stations" not in existing:
        op.create_table(
            "stations",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("station_code", sa.String(length=50), nullable=False),
            sa.Column("name", sa.String(length=200), nullable=False),
            sa.Column("lat", sa.Float(), nullable=False),
            sa.Column("lon", sa.Float(), nullable=False),
            sa.Column("city", sa.String(length=100), nullable=False),
            sa.Column("ward_id", sa.Integer(), sa.ForeignKey("wards.id"), nullable=True),
            sa.Column("active", sa.Boolean(), nullable=False),
            sa.Column("last_calibrated_at", sa.DateTime(), nullable=True),
            sa.Column("last_maintenance_at", sa.DateTime(), nullable=True),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_stations_station_code", "stations", ["station_code"], unique=True)
        op.create_index("ix_stations_city", "stations", ["city"], unique=False)

    if "readings" not in existing:
        op.create_table(
            "readings",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("station_id", sa.Integer(), sa.ForeignKey("stations.id"), nullable=False),
            sa.Column("measured_at", sa.DateTime(), nullable=False),
            sa.Column("pm25", sa.Float(), nullable=True),
            sa.Column("pm10", sa.Float(), nullable=True),
            sa.Column("no2", sa.Float(), nullable=True),
            sa.Column("so2", sa.Float(), nullable=True),
            sa.Column("co", sa.Float(), nullable=True),
            sa.Column("o3", sa.Float(), nullable=True),
            sa.Column("aqi", sa.Float(), nullable=True),
            sa.Column("category", sa.String(length=50), nullable=True),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_readings_station_id", "readings", ["station_id"], unique=False)
        op.create_index("ix_readings_measured_at", "readings", ["measured_at"], unique=False)
        op.create_index("ix_readings_station_time", "readings", ["station_id", "measured_at"], unique=False)

    if "weather" not in existing:
        op.create_table(
            "weather",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("city", sa.String(length=100), nullable=False),
            sa.Column("recorded_at", sa.DateTime(), nullable=False),
            sa.Column("temp_c", sa.Float(), nullable=True),
            sa.Column("humidity_pct", sa.Float(), nullable=True),
            sa.Column("wind_speed", sa.Float(), nullable=True),
            sa.Column("wind_dir", sa.Float(), nullable=True),
            sa.Column("pressure", sa.Float(), nullable=True),
            sa.Column("precipitation", sa.Float(), nullable=True),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_weather_city", "weather", ["city"], unique=False)
        op.create_index("ix_weather_recorded_at", "weather", ["recorded_at"], unique=False)

    if "forecasts" not in existing:
        op.create_table(
            "forecasts",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("ward_id", sa.Integer(), sa.ForeignKey("wards.id"), nullable=False),
            sa.Column("generated_at", sa.DateTime(), nullable=False),
            sa.Column("forecast_for", sa.DateTime(), nullable=False),
            sa.Column("horizon_hours", sa.Integer(), nullable=False),
            sa.Column("predicted_aqi", sa.Float(), nullable=False),
            sa.Column("predicted_category", sa.String(length=50), nullable=False),
            sa.Column("confidence_lower", sa.Float(), nullable=True),
            sa.Column("confidence_upper", sa.Float(), nullable=True),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_forecasts_ward_id", "forecasts", ["ward_id"], unique=False)
        op.create_index("ix_forecasts_forecast_for", "forecasts", ["forecast_for"], unique=False)

    if "attributions" not in existing:
        op.create_table(
            "attributions",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("ward_id", sa.Integer(), sa.ForeignKey("wards.id"), nullable=False),
            sa.Column("computed_at", sa.DateTime(), nullable=False),
            sa.Column("traffic_pct", sa.Float(), nullable=False),
            sa.Column("industrial_pct", sa.Float(), nullable=False),
            sa.Column("construction_pct", sa.Float(), nullable=False),
            sa.Column("biomass_pct", sa.Float(), nullable=False),
            sa.Column("residential_pct", sa.Float(), nullable=False),
            sa.Column("primary_source", sa.String(length=50), nullable=False),
            sa.Column("confidence", sa.Float(), nullable=False),
            sa.Column("explanation", sa.Text(), nullable=True),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_attributions_ward_id", "attributions", ["ward_id"], unique=False)
        op.create_index("ix_attribution_ward_time", "attributions", ["ward_id", "computed_at"], unique=False)

    if "enforcement_queue" not in existing:
        op.create_table(
            "enforcement_queue",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("ward_id", sa.Integer(), sa.ForeignKey("wards.id"), nullable=False),
            sa.Column("city", sa.String(length=100), nullable=False),
            sa.Column("priority_score", sa.Float(), nullable=False),
            sa.Column("action_text", sa.Text(), nullable=False),
            sa.Column("target_type", sa.String(length=50), nullable=False),
            sa.Column("status", sa.String(length=20), nullable=False),
            sa.Column("alerts_sent", sa.Integer(), nullable=True),
            sa.Column("alerts_confirmed", sa.Integer(), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("resolved_at", sa.DateTime(), nullable=True),
            sa.Column("detected_at", sa.DateTime(), nullable=True),
            sa.Column("acknowledged_at", sa.DateTime(), nullable=True),
            sa.Column("evidence_notes", sa.Text(), nullable=True),
            sa.Column("evidence_photo_url", sa.Text(), nullable=True),
            sa.Column("evidence_severity", sa.String(length=20), nullable=True),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_enforcement_queue_ward_id", "enforcement_queue", ["ward_id"], unique=False)
        op.create_index("ix_enforcement_queue_city", "enforcement_queue", ["city"], unique=False)
        op.create_index("ix_enforcement_queue_priority_score", "enforcement_queue", ["priority_score"], unique=False)
        op.create_index("ix_enforcement_queue_status", "enforcement_queue", ["status"], unique=False)
        op.create_index("ix_enforcement_city_status", "enforcement_queue", ["city", "status"], unique=False)

    if "documents" not in existing:
        op.create_table(
            "documents",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("title", sa.String(length=500), nullable=False),
            sa.Column("content", sa.Text(), nullable=False),
            sa.Column("source", sa.String(length=200), nullable=False),
            sa.Column("doc_type", sa.String(length=50), nullable=False),
            sa.Column("embedding", sa.Text(), nullable=True),
            sa.Column("meta", sa.Text(), nullable=True),
            sa.PrimaryKeyConstraint("id"),
        )

    if "advisory_logs" not in existing:
        op.create_table(
            "advisory_logs",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("session_id", sa.String(length=100), nullable=False),
            sa.Column("question", sa.Text(), nullable=False),
            sa.Column("answer", sa.Text(), nullable=False),
            sa.Column("language", sa.String(length=10), nullable=False),
            sa.Column("lat", sa.Float(), nullable=True),
            sa.Column("lon", sa.Float(), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.PrimaryKeyConstraint("id"),
        )

    if "citizen_reports" not in existing:
        op.create_table(
            "citizen_reports",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("ward_id", sa.Integer(), sa.ForeignKey("wards.id"), nullable=False),
            sa.Column("city", sa.String(length=100), nullable=False),
            sa.Column("reporter_name", sa.String(length=200), nullable=False),
            sa.Column("report_type", sa.String(length=50), nullable=False),
            sa.Column("description", sa.Text(), nullable=False),
            sa.Column("severity", sa.String(length=20), nullable=False),
            sa.Column("lat", sa.Float(), nullable=False),
            sa.Column("lon", sa.Float(), nullable=False),
            sa.Column("status", sa.String(length=20), nullable=False),
            sa.Column("upvote_count", sa.Integer(), nullable=False),
            sa.Column("photo_url", sa.Text(), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_citizen_reports_ward_id", "citizen_reports", ["ward_id"], unique=False)
        op.create_index("ix_citizen_reports_city", "citizen_reports", ["city"], unique=False)

    if "deliberation_logs" not in existing:
        op.create_table(
            "deliberation_logs",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("ward_id", sa.Integer(), sa.ForeignKey("wards.id"), nullable=False),
            sa.Column("consensus_action", sa.Text(), nullable=False),
            sa.Column("expected_aqi_reduction", sa.Float(), nullable=False),
            sa.Column("health_impact", sa.Text(), nullable=False),
            sa.Column("economic_cost", sa.Text(), nullable=False),
            sa.Column("confidence", sa.Float(), nullable=False),
            sa.Column("dissenting_views", sa.Text(), nullable=True),
            sa.Column("evidence_citations", sa.Text(), nullable=True),
            sa.Column("timeline", sa.String(length=100), nullable=True),
            sa.Column("agent_count", sa.Integer(), nullable=False),
            sa.Column("avg_agent_confidence", sa.Float(), nullable=False),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_deliberation_logs_ward_id", "deliberation_logs", ["ward_id"], unique=False)

    if "verification_readings" not in existing:
        op.create_table(
            "verification_readings",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("station_id", sa.Integer(), sa.ForeignKey("stations.id"), nullable=False),
            sa.Column("measured_at", sa.DateTime(), nullable=False),
            sa.Column("source_name", sa.String(length=100), nullable=False),
            sa.Column("aqi", sa.Float(), nullable=True),
            sa.Column("pm25", sa.Float(), nullable=True),
            sa.Column("pm10", sa.Float(), nullable=True),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_verification_readings_station_id", "verification_readings", ["station_id"], unique=False)
        op.create_index("ix_verification_readings_measured_at", "verification_readings", ["measured_at"], unique=False)

    if "citizen_subscriptions" not in existing:
        op.create_table(
            "citizen_subscriptions",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("city", sa.String(length=100), nullable=False),
            sa.Column("ward_id", sa.Integer(), sa.ForeignKey("wards.id"), nullable=False),
            sa.Column("phone_number", sa.String(length=20), nullable=True),
            sa.Column("email", sa.String(length=150), nullable=True),
            sa.Column("language", sa.String(length=10), nullable=False),
            sa.Column("notify_level", sa.String(length=20), nullable=False),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_citizen_subscriptions_city", "citizen_subscriptions", ["city"], unique=False)
        op.create_index("ix_citizen_subscriptions_ward_id", "citizen_subscriptions", ["ward_id"], unique=False)


def downgrade() -> None:
    for tbl in [
        "citizen_subscriptions",
        "verification_readings",
        "deliberation_logs",
        "citizen_reports",
        "advisory_logs",
        "documents",
        "enforcement_queue",
        "attributions",
        "forecasts",
        "weather",
        "readings",
        "stations",
        "wards",
    ]:
        op.drop_table(tbl)
