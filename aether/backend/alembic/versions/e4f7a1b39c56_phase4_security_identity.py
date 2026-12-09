"""phase4 security and identity models

Revision ID: e4f7a1b39c56
Revises: d3e6f9a21b45
Create Date: 2026-12-08 17:35:00.000000

"""
from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


# revision identifiers, used by Alembic.
revision = "e4f7a1b39c56"
down_revision = "d3e6f9a21b45"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = inspect(bind)
    existing_tables = set(insp.get_table_names())

    if "users" in existing_tables:
        user_cols = {c["name"] for c in insp.get_columns("users")}
        with op.batch_alter_table("users") as batch_op:
            if "phone_number" not in user_cols:
                batch_op.add_column(sa.Column("phone_number", sa.String(length=30), nullable=True))
            if "phone_verified" not in user_cols:
                batch_op.add_column(
                    sa.Column("phone_verified", sa.Boolean(), nullable=False, server_default=sa.false())
                )
            if "mfa_enabled" not in user_cols:
                batch_op.add_column(
                    sa.Column("mfa_enabled", sa.Boolean(), nullable=False, server_default=sa.false())
                )
            if "mfa_secret" not in user_cols:
                batch_op.add_column(sa.Column("mfa_secret", sa.String(length=64), nullable=True))
            if "recovery_codes_hash" not in user_cols:
                batch_op.add_column(sa.Column("recovery_codes_hash", sa.Text(), nullable=True))

    if "organizations" not in existing_tables:
        op.create_table(
            "organizations",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("name", sa.String(length=150), nullable=False),
            sa.Column("slug", sa.String(length=80), nullable=False),
            sa.Column("org_type", sa.String(length=40), nullable=False),
            sa.Column("city", sa.String(length=100), nullable=False),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_organizations_slug", "organizations", ["slug"], unique=True)
        op.create_index("ix_organizations_city", "organizations", ["city"], unique=False)

    if "ward_memberships" not in existing_tables:
        op.create_table(
            "ward_memberships",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("user_id", sa.Integer(), nullable=False),
            sa.Column("organization_id", sa.Integer(), nullable=True),
            sa.Column("ward_id", sa.Integer(), nullable=True),
            sa.Column("role", sa.String(length=30), nullable=False),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
            sa.ForeignKeyConstraint(["organization_id"], ["organizations.id"]),
            sa.ForeignKeyConstraint(["ward_id"], ["wards.id"]),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("user_id", "ward_id", name="uq_ward_membership_user_ward"),
        )
        op.create_index("ix_ward_memberships_user_id", "ward_memberships", ["user_id"], unique=False)
        op.create_index("ix_ward_memberships_organization_id", "ward_memberships", ["organization_id"], unique=False)
        op.create_index("ix_ward_memberships_ward_id", "ward_memberships", ["ward_id"], unique=False)

    if "auth_verification_tokens" not in existing_tables:
        op.create_table(
            "auth_verification_tokens",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("user_id", sa.Integer(), nullable=False),
            sa.Column("purpose", sa.String(length=30), nullable=False),
            sa.Column("token_hash", sa.String(length=64), nullable=False),
            sa.Column("target", sa.String(length=150), nullable=True),
            sa.Column("expires_at", sa.DateTime(), nullable=False),
            sa.Column("used_at", sa.DateTime(), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_auth_verification_tokens_user_id", "auth_verification_tokens", ["user_id"], unique=False)
        op.create_index("ix_auth_verification_tokens_purpose", "auth_verification_tokens", ["purpose"], unique=False)
        op.create_index("ix_auth_verification_tokens_token_hash", "auth_verification_tokens", ["token_hash"], unique=True)
        op.create_index("ix_auth_verification_tokens_expires_at", "auth_verification_tokens", ["expires_at"], unique=False)

    if "user_sessions" not in existing_tables:
        op.create_table(
            "user_sessions",
            sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
            sa.Column("user_id", sa.Integer(), nullable=False),
            sa.Column("refresh_jti", sa.String(length=64), nullable=False),
            sa.Column("ip_address", sa.String(length=64), nullable=True),
            sa.Column("user_agent", sa.String(length=256), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
            sa.Column("last_seen_at", sa.DateTime(), nullable=False),
            sa.Column("revoked_at", sa.DateTime(), nullable=True),
            sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_user_sessions_user_id", "user_sessions", ["user_id"], unique=False)
        op.create_index("ix_user_sessions_refresh_jti", "user_sessions", ["refresh_jti"], unique=True)
        op.create_index("ix_user_sessions_revoked_at", "user_sessions", ["revoked_at"], unique=False)


def downgrade() -> None:
    op.drop_table("user_sessions")
    op.drop_table("auth_verification_tokens")
    op.drop_table("ward_memberships")
    op.drop_table("organizations")
