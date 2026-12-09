"""
AETHER — SQLAlchemy ORM Models
All database tables for the platform.
Python 3.8 compatible.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    false,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def _now() -> datetime:
    """Return current UTC time. Replaces deprecated datetime.utcnow()."""
    return datetime.now(timezone.utc)


class Station(Base):
    __tablename__ = "stations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    station_code: Mapped[str] = mapped_column(String(50), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(200))
    lat: Mapped[float] = mapped_column(Float)
    lon: Mapped[float] = mapped_column(Float)
    city: Mapped[str] = mapped_column(String(100), default="Kolkata", index=True)
    ward_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("wards.id"), nullable=True
    )
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    last_calibrated_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime, nullable=True
    )
    last_maintenance_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime, nullable=True
    )

    def __repr__(self):
        return f"<Station {self.name} ({self.city})>"


class Reading(Base):
    __tablename__ = "readings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    station_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("stations.id"), index=True
    )
    measured_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    pm25: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    pm10: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    no2: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    so2: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    co: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    o3: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    aqi: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    category: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    source: Mapped[str] = mapped_column(String(40), default="waqi")
    quality_flag: Mapped[str] = mapped_column(String(20), default="valid")

    # Compound index: accelerates "latest reading per station" subqueries
    __table_args__ = (Index("ix_readings_station_time", "station_id", "measured_at"),)


class Weather(Base):
    __tablename__ = "weather"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    city: Mapped[str] = mapped_column(String(100), index=True)
    recorded_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    temp_c: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    humidity_pct: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    wind_speed: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    wind_dir: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    pressure: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    precipitation: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    is_forecast: Mapped[bool] = mapped_column(Boolean, default=False, index=True)


class Ward(Base):
    __tablename__ = "wards"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    ward_no: Mapped[int] = mapped_column(Integer, index=True)
    name: Mapped[str] = mapped_column(String(200))
    city: Mapped[str] = mapped_column(String(100), default="Kolkata", index=True)
    lat: Mapped[float] = mapped_column(Float)
    lon: Mapped[float] = mapped_column(Float)
    population: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    school_count: Mapped[int] = mapped_column(Integer, default=0)
    hospital_count: Mapped[int] = mapped_column(Integer, default=0)
    road_density: Mapped[float] = mapped_column(Float, default=0.0)
    industrial_score: Mapped[float] = mapped_column(Float, default=0.0)
    construction_count: Mapped[int] = mapped_column(Integer, default=0)
    geojson: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    elderly_percentage: Mapped[float] = mapped_column(Float, default=0.0)
    child_percentage: Mapped[float] = mapped_column(Float, default=0.0)
    low_income_percentage: Mapped[float] = mapped_column(Float, default=0.0)
    svi_index: Mapped[float] = mapped_column(Float, default=0.0)


class Forecast(Base):
    __tablename__ = "forecasts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    ward_id: Mapped[int] = mapped_column(Integer, ForeignKey("wards.id"), index=True)
    generated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    forecast_for: Mapped[datetime] = mapped_column(DateTime, index=True)
    horizon_hours: Mapped[int] = mapped_column(Integer)
    predicted_aqi: Mapped[float] = mapped_column(Float)
    predicted_category: Mapped[str] = mapped_column(String(50))
    confidence_lower: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    confidence_upper: Mapped[Optional[float]] = mapped_column(Float, nullable=True)


class Attribution(Base):
    __tablename__ = "attributions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    ward_id: Mapped[int] = mapped_column(Integer, ForeignKey("wards.id"), index=True)
    computed_at: Mapped[datetime] = mapped_column(DateTime, default=_now)
    traffic_pct: Mapped[float] = mapped_column(Float, default=0.0)
    industrial_pct: Mapped[float] = mapped_column(Float, default=0.0)
    construction_pct: Mapped[float] = mapped_column(Float, default=0.0)
    biomass_pct: Mapped[float] = mapped_column(Float, default=0.0)
    residential_pct: Mapped[float] = mapped_column(Float, default=0.0)
    primary_source: Mapped[str] = mapped_column(String(50))
    confidence: Mapped[float] = mapped_column(Float)
    explanation: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    # Compound index: accelerates latest-attribution-per-ward lookups
    __table_args__ = (Index("ix_attribution_ward_time", "ward_id", "computed_at"),)


class EnforcementAction(Base):
    __tablename__ = "enforcement_queue"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    ward_id: Mapped[int] = mapped_column(Integer, ForeignKey("wards.id"), index=True)
    city: Mapped[str] = mapped_column(String(100), default="Kolkata", index=True)
    priority_score: Mapped[float] = mapped_column(Float, index=True)
    action_text: Mapped[str] = mapped_column(Text)
    target_type: Mapped[str] = mapped_column(String(50))
    status: Mapped[str] = mapped_column(String(20), default="open", index=True)
    alerts_sent: Mapped[int] = mapped_column(Integer, default=0, nullable=True)
    alerts_confirmed: Mapped[int] = mapped_column(Integer, default=0, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)
    resolved_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    detected_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    acknowledged_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    evidence_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    evidence_photo_url: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    evidence_severity: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    signed_by: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    signed_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    statutory_basis: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)

    # Compound index: accelerates city+status filter (most common query pattern)
    __table_args__ = (Index("ix_enforcement_city_status", "city", "status"),)


class Document(Base):
    """RAG Corpus"""

    __tablename__ = "documents"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    title: Mapped[str] = mapped_column(String(500))
    content: Mapped[str] = mapped_column(Text)
    source: Mapped[str] = mapped_column(String(200))
    doc_type: Mapped[str] = mapped_column(String(50))
    embedding: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    meta: Mapped[Optional[str]] = mapped_column(Text, nullable=True)


class AdvisoryLog(Base):
    __tablename__ = "advisory_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    session_id: Mapped[str] = mapped_column(String(100))
    question: Mapped[str] = mapped_column(Text)
    answer: Mapped[str] = mapped_column(Text)
    language: Mapped[str] = mapped_column(String(10), default="en")
    lat: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    lon: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)


class CitizenReport(Base):
    __tablename__ = "citizen_reports"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    ward_id: Mapped[int] = mapped_column(Integer, ForeignKey("wards.id"), index=True)
    city: Mapped[str] = mapped_column(String(100), default="Kolkata", index=True)
    reporter_name: Mapped[str] = mapped_column(String(200), default="Anonymous")
    report_type: Mapped[str] = mapped_column(
        String(50)
    )  # "garbage_burning", "construction_dust", "industrial_smoke", "vehicle_emissions", "other"
    description: Mapped[str] = mapped_column(Text)
    severity: Mapped[str] = mapped_column(
        String(20), default="medium"
    )  # "low", "medium", "high"
    lat: Mapped[float] = mapped_column(Float)
    lon: Mapped[float] = mapped_column(Float)
    status: Mapped[str] = mapped_column(
        String(20), default="pending"
    )  # "pending", "verified", "dispatched", "resolved"
    upvote_count: Mapped[int] = mapped_column(Integer, default=0)
    photo_url: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    user_id: Mapped[Optional[int]] = mapped_column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    deleted_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True, index=True)
    deleted_by: Mapped[Optional[int]] = mapped_column(Integer, ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    # Optional relationship mapping back to Ward
    ward = relationship("Ward")


class DeliberationLog(Base):
    __tablename__ = "deliberation_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    ward_id: Mapped[int] = mapped_column(Integer, ForeignKey("wards.id"), index=True)
    consensus_action: Mapped[str] = mapped_column(Text)
    expected_aqi_reduction: Mapped[float] = mapped_column(Float)
    health_impact: Mapped[str] = mapped_column(Text)
    economic_cost: Mapped[str] = mapped_column(Text)
    confidence: Mapped[float] = mapped_column(Float)
    dissenting_views: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    evidence_citations: Mapped[Optional[str]] = mapped_column(
        Text, nullable=True
    )  # Store JSON serialized list
    timeline: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    agent_count: Mapped[int] = mapped_column(Integer, default=5)
    avg_agent_confidence: Mapped[float] = mapped_column(Float)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    # Optional relationship mapping back to Ward
    ward = relationship("Ward")


class VerificationReading(Base):
    __tablename__ = "verification_readings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    station_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("stations.id"), index=True
    )
    measured_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    source_name: Mapped[str] = mapped_column(
        String(100), default="OpenAQ Public Network"
    )
    aqi: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    pm25: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    pm10: Mapped[Optional[float]] = mapped_column(Float, nullable=True)

    station = relationship("Station")


class CitizenAlertSubscription(Base):
    __tablename__ = "citizen_subscriptions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    city: Mapped[str] = mapped_column(String(100), default="Kolkata", index=True)
    ward_id: Mapped[int] = mapped_column(Integer, ForeignKey("wards.id"), index=True)
    phone_number: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    email: Mapped[Optional[str]] = mapped_column(String(150), nullable=True)
    language: Mapped[str] = mapped_column(String(10), default="en")
    notify_level: Mapped[str] = mapped_column(
        String(20), default="poor"
    )  # "moderate", "poor", "very_poor", "severe"
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    ward = relationship("Ward")


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    email: Mapped[str] = mapped_column(String(150), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(120))
    role: Mapped[str] = mapped_column(String(30), default="citizen")  # citizen, field_officer, technician, ward_official, commissioner, admin
    password_hash: Mapped[str] = mapped_column(String(256))
    phone_number: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    email_verified: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    phone_verified: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    mfa_enabled: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    mfa_secret: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    recovery_codes_hash: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    last_login_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)


class Organization(Base):
    __tablename__ = "organizations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(150))
    slug: Mapped[str] = mapped_column(String(80), unique=True, index=True)
    org_type: Mapped[str] = mapped_column(String(40), default="municipal")  # municipal, regulator, civic
    city: Mapped[str] = mapped_column(String(100), default="Kolkata", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)


class WardMembership(Base):
    __tablename__ = "ward_memberships"
    __table_args__ = (
        UniqueConstraint("user_id", "ward_id", name="uq_ward_membership_user_ward"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id"), index=True)
    organization_id: Mapped[Optional[int]] = mapped_column(Integer, ForeignKey("organizations.id"), nullable=True, index=True)
    ward_id: Mapped[Optional[int]] = mapped_column(Integer, ForeignKey("wards.id"), nullable=True, index=True)
    role: Mapped[str] = mapped_column(String(30), default="citizen")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)


class AuthVerificationToken(Base):
    __tablename__ = "auth_verification_tokens"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id"), index=True)
    purpose: Mapped[str] = mapped_column(String(30), index=True)  # email_verify, phone_verify, password_reset
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    target: Mapped[Optional[str]] = mapped_column(String(150), nullable=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    used_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)


class UserSession(Base):
    __tablename__ = "user_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id"), index=True)
    refresh_jti: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    ip_address: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    user_agent: Mapped[Optional[str]] = mapped_column(String(256), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime, default=_now)
    revoked_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True, index=True)


class ReportUpvote(Base):
    __tablename__ = "report_upvotes"
    __table_args__ = (
        UniqueConstraint("user_id", "report_id", name="uq_report_upvotes_user_report"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id"), index=True)
    report_id: Mapped[int] = mapped_column(Integer, ForeignKey("citizen_reports.id"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now)


class IndustrialFacility(Base):
    __tablename__ = "industrial_facilities"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    ward_id: Mapped[int] = mapped_column(Integer, ForeignKey("wards.id"), index=True)
    city: Mapped[str] = mapped_column(String(100), default="Kolkata", index=True)
    name: Mapped[str] = mapped_column(String(150))
    industry_type: Mapped[str] = mapped_column(String(80))
    compliance_status: Mapped[str] = mapped_column(String(30), default="compliant")  # compliant, warning, violation
    permit_expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    last_inspected_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    violation_count: Mapped[int] = mapped_column(Integer, default=0)
    estimated_pm25_kg_day: Mapped[float] = mapped_column(Float, default=12.0)

    ward = relationship("Ward")


class NotificationLog(Base):
    __tablename__ = "notification_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    action_id: Mapped[Optional[int]] = mapped_column(Integer, ForeignKey("enforcement_queue.id"), nullable=True, index=True)
    ward_id: Mapped[int] = mapped_column(Integer, ForeignKey("wards.id"), index=True)
    city: Mapped[str] = mapped_column(String(100), default="Kolkata", index=True)
    channel: Mapped[str] = mapped_column(String(30), default="sms_whatsapp")  # sms_whatsapp, email, ivr
    recipient_count: Mapped[int] = mapped_column(Integer, default=0)
    confirmed_count: Mapped[int] = mapped_column(Integer, default=0)
    delivery_status: Mapped[str] = mapped_column(String(30), default="queued")  # sent, dry_run, failed
    message_preview: Mapped[str] = mapped_column(Text)
    provider_ref: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    sent_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    ward = relationship("Ward")


class AuditEvent(Base):
    """Append-only, hash-chained audit log for RTI and legal defensibility."""

    __tablename__ = "audit_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    actor_username: Mapped[str] = mapped_column(String(120), index=True)
    actor_role: Mapped[str] = mapped_column(String(50), index=True)
    action: Mapped[str] = mapped_column(String(100), index=True)
    entity_type: Mapped[str] = mapped_column(String(60), index=True)
    entity_id: Mapped[Optional[str]] = mapped_column(
        String(60), nullable=True, index=True
    )
    city: Mapped[Optional[str]] = mapped_column(String(100), nullable=True, index=True)
    details_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    prev_hash: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    event_hash: Mapped[str] = mapped_column(String(64), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now, index=True)


class IngestionJob(Base):
    """Durable ingestion job queue supporting retries and dead-letter handling."""

    __tablename__ = "ingestion_jobs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    city: Mapped[str] = mapped_column(String(100), index=True)
    source: Mapped[str] = mapped_column(String(40), index=True)  # waqi, open_meteo_weather, verification
    status: Mapped[str] = mapped_column(String(30), default="pending", index=True)  # pending, running, completed, retrying, dead_letter
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    max_attempts: Mapped[int] = mapped_column(Integer, default=3)
    next_retry_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True, index=True)
    fetched_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    records_inserted: Mapped[int] = mapped_column(Integer, default=0)
    last_error: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now, index=True)


class IngestionRawPayload(Base):
    """Audit store of raw upstream ingestion payloads and processing errors."""

    __tablename__ = "ingestion_raw_payloads"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    job_id: Mapped[Optional[int]] = mapped_column(Integer, ForeignKey("ingestion_jobs.id"), nullable=True, index=True)
    city: Mapped[str] = mapped_column(String(100), index=True)
    source: Mapped[str] = mapped_column(String(40), index=True)
    fetched_at: Mapped[datetime] = mapped_column(DateTime, default=_now, index=True)
    payload_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="ok")  # ok, error
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)


class ModelRegistry(Base):
    """Authoritative forecast model registry tracking version, window, metrics, and promotion status."""

    __tablename__ = "model_registry"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    city: Mapped[str] = mapped_column(String(100), index=True)
    scope: Mapped[str] = mapped_column(String(20), default="city", index=True)  # city, station, ward
    scope_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    horizon_hours: Mapped[int] = mapped_column(Integer, index=True)
    version: Mapped[str] = mapped_column(String(80), index=True)
    model_name: Mapped[str] = mapped_column(String(80), default="XGBoost+Weather")
    train_window_start: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    train_window_end: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    n_train: Mapped[int] = mapped_column(Integer, default=0)
    n_val: Mapped[int] = mapped_column(Integer, default=0)
    n_test: Mapped[int] = mapped_column(Integer, default=0)
    rmse_model: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    rmse_baseline: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    mae: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    r2: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    improvement_pct: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    residual_q10: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    residual_q50: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    residual_q90: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    weather_inputs_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    data_completeness: Mapped[float] = mapped_column(Float, default=0.0)
    promoted: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    rejection_reason: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    artifact_filename: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=_now, index=True)
