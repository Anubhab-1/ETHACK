"""phase2_model_registry

Revision ID: d3e6f9a21b45
Revises: c2d5e8f10a34
Create Date: 2026-12-08 17:10:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "d3e6f9a21b45"
down_revision: Union[str, None] = "c2d5e8f10a34"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    existing_tables = set(sa.inspect(bind).get_table_names())
    if "model_registry" not in existing_tables:
        op.create_table(
            "model_registry",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("city", sa.String(length=100), nullable=False),
            sa.Column("scope", sa.String(length=20), nullable=False),
            sa.Column("scope_id", sa.Integer(), nullable=True),
            sa.Column("horizon_hours", sa.Integer(), nullable=False),
            sa.Column("version", sa.String(length=80), nullable=False),
            sa.Column("model_name", sa.String(length=80), nullable=False),
            sa.Column("train_window_start", sa.DateTime(), nullable=True),
            sa.Column("train_window_end", sa.DateTime(), nullable=True),
            sa.Column("n_train", sa.Integer(), nullable=False),
            sa.Column("n_val", sa.Integer(), nullable=False),
            sa.Column("n_test", sa.Integer(), nullable=False),
            sa.Column("rmse_model", sa.Float(), nullable=True),
            sa.Column("rmse_baseline", sa.Float(), nullable=True),
            sa.Column("mae", sa.Float(), nullable=True),
            sa.Column("r2", sa.Float(), nullable=True),
            sa.Column("improvement_pct", sa.Float(), nullable=True),
            sa.Column("residual_q10", sa.Float(), nullable=True),
            sa.Column("residual_q50", sa.Float(), nullable=True),
            sa.Column("residual_q90", sa.Float(), nullable=True),
            sa.Column("weather_inputs_json", sa.Text(), nullable=True),
            sa.Column("data_completeness", sa.Float(), nullable=False),
            sa.Column("promoted", sa.Boolean(), nullable=False),
            sa.Column("rejection_reason", sa.String(length=200), nullable=True),
            sa.Column("artifact_filename", sa.String(length=120), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_model_registry_city", "model_registry", ["city"], unique=False)
        op.create_index("ix_model_registry_scope", "model_registry", ["scope"], unique=False)
        op.create_index("ix_model_registry_horizon_hours", "model_registry", ["horizon_hours"], unique=False)
        op.create_index("ix_model_registry_version", "model_registry", ["version"], unique=False)
        op.create_index("ix_model_registry_promoted", "model_registry", ["promoted"], unique=False)
        op.create_index("ix_model_registry_created_at", "model_registry", ["created_at"], unique=False)


def downgrade() -> None:
    op.drop_table("model_registry")
