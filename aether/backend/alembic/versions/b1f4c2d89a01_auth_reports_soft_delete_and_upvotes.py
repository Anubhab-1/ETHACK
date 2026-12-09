"""auth_reports_soft_delete_and_upvotes

Revision ID: b1f4c2d89a01
Revises: 83a793a06977
Create Date: 2026-12-08 11:36:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "b1f4c2d89a01"
down_revision: Union[str, None] = "83a793a06977"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("users", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column("email_verified", sa.Boolean(), nullable=False, server_default=sa.false())
        )
        batch_op.add_column(sa.Column("last_login_at", sa.DateTime(), nullable=True))

    with op.batch_alter_table("citizen_reports", schema=None) as batch_op:
        batch_op.add_column(sa.Column("user_id", sa.Integer(), nullable=True))
        batch_op.add_column(sa.Column("deleted_at", sa.DateTime(), nullable=True))
        batch_op.add_column(sa.Column("deleted_by", sa.Integer(), nullable=True))
        batch_op.create_index(batch_op.f("ix_citizen_reports_user_id"), ["user_id"], unique=False)
        batch_op.create_index(batch_op.f("ix_citizen_reports_deleted_at"), ["deleted_at"], unique=False)
        batch_op.create_foreign_key(
            "fk_citizen_reports_user_id_users", "users", ["user_id"], ["id"]
        )
        batch_op.create_foreign_key(
            "fk_citizen_reports_deleted_by_users", "users", ["deleted_by"], ["id"]
        )

    op.create_table(
        "report_upvotes",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("report_id", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["report_id"], ["citizen_reports.id"], name="fk_report_upvotes_report_id"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name="fk_report_upvotes_user_id"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "report_id", name="uq_report_upvotes_user_report"),
    )
    op.create_index(op.f("ix_report_upvotes_user_id"), "report_upvotes", ["user_id"], unique=False)
    op.create_index(op.f("ix_report_upvotes_report_id"), "report_upvotes", ["report_id"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_report_upvotes_report_id"), table_name="report_upvotes")
    op.drop_index(op.f("ix_report_upvotes_user_id"), table_name="report_upvotes")
    op.drop_table("report_upvotes")

    with op.batch_alter_table("citizen_reports", schema=None) as batch_op:
        batch_op.drop_constraint("fk_citizen_reports_deleted_by_users", type_="foreignkey")
        batch_op.drop_constraint("fk_citizen_reports_user_id_users", type_="foreignkey")
        batch_op.drop_index(batch_op.f("ix_citizen_reports_deleted_at"))
        batch_op.drop_index(batch_op.f("ix_citizen_reports_user_id"))
        batch_op.drop_column("deleted_by")
        batch_op.drop_column("deleted_at")
        batch_op.drop_column("user_id")

    with op.batch_alter_table("users", schema=None) as batch_op:
        batch_op.drop_column("last_login_at")
        batch_op.drop_column("email_verified")
