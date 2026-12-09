"""phase1_ingestion_and_provenance

Revision ID: c2d5e8f10a34
Revises: b1f4c2d89a01
Create Date: 2026-12-08 17:02:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "c2d5e8f10a34"
down_revision: Union[str, None] = "b1f4c2d89a01"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    reading_cols = {c["name"] for c in inspector.get_columns("readings")}
    with op.batch_alter_table("readings", schema=None) as batch_op:
        if "source" not in reading_cols:
            batch_op.add_column(sa.Column("source", sa.String(length=40), nullable=False, server_default="waqi"))
        if "quality_flag" not in reading_cols:
            batch_op.add_column(sa.Column("quality_flag", sa.String(length=20), nullable=False, server_default="valid"))

    weather_cols = {c["name"] for c in inspector.get_columns("weather")}
    with op.batch_alter_table("weather", schema=None) as batch_op:
        if "is_forecast" not in weather_cols:
            batch_op.add_column(sa.Column("is_forecast", sa.Boolean(), nullable=False, server_default=sa.false()))
            batch_op.create_index("ix_weather_is_forecast", ["is_forecast"], unique=False)

    if "ingestion_jobs" not in existing_tables:
        op.create_table(
            "ingestion_jobs",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("city", sa.String(length=100), nullable=False),
            sa.Column("source", sa.String(length=40), nullable=False),
            sa.Column("status", sa.String(length=30), nullable=False),
            sa.Column("attempts", sa.Integer(), nullable=False),
            sa.Column("max_attempts", sa.Integer(), nullable=False),
            sa.Column("next_retry_at", sa.DateTime(), nullable=True),
            sa.Column("fetched_at", sa.DateTime(), nullable=True),
            sa.Column("completed_at", sa.DateTime(), nullable=True),
            sa.Column("records_inserted", sa.Integer(), nullable=False),
            sa.Column("last_error", sa.Text(), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_ingestion_jobs_city", "ingestion_jobs", ["city"], unique=False)
        op.create_index("ix_ingestion_jobs_source", "ingestion_jobs", ["source"], unique=False)
        op.create_index("ix_ingestion_jobs_status", "ingestion_jobs", ["status"], unique=False)
        op.create_index("ix_ingestion_jobs_next_retry_at", "ingestion_jobs", ["next_retry_at"], unique=False)
        op.create_index("ix_ingestion_jobs_created_at", "ingestion_jobs", ["created_at"], unique=False)

    if "ingestion_raw_payloads" not in existing_tables:
        op.create_table(
            "ingestion_raw_payloads",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("job_id", sa.Integer(), sa.ForeignKey("ingestion_jobs.id"), nullable=True),
            sa.Column("city", sa.String(length=100), nullable=False),
            sa.Column("source", sa.String(length=40), nullable=False),
            sa.Column("fetched_at", sa.DateTime(), nullable=False),
            sa.Column("payload_json", sa.Text(), nullable=True),
            sa.Column("status", sa.String(length=20), nullable=False),
            sa.Column("error_message", sa.Text(), nullable=True),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_ingestion_raw_payloads_job_id", "ingestion_raw_payloads", ["job_id"], unique=False)
        op.create_index("ix_ingestion_raw_payloads_city", "ingestion_raw_payloads", ["city"], unique=False)
        op.create_index("ix_ingestion_raw_payloads_source", "ingestion_raw_payloads", ["source"], unique=False)
        op.create_index("ix_ingestion_raw_payloads_fetched_at", "ingestion_raw_payloads", ["fetched_at"], unique=False)


def downgrade() -> None:
    op.drop_table("ingestion_raw_payloads")
    op.drop_table("ingestion_jobs")
    with op.batch_alter_table("weather", schema=None) as batch_op:
        batch_op.drop_index("ix_weather_is_forecast")
        batch_op.drop_column("is_forecast")
    with op.batch_alter_table("readings", schema=None) as batch_op:
        batch_op.drop_column("quality_flag")
        batch_op.drop_column("source")
