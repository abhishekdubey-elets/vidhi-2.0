"""Add project input sources.

Revision ID: 0003_project_input_sources
Revises: 0002_website_scans
Create Date: 2026-07-18
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0003_project_input_sources"
down_revision: str | None = "0002_website_scans"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "project_input_sources",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("uuid_generate_v4()")),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("source_type", sa.String(80), nullable=False),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("uri", sa.Text()),
        sa.Column("status", sa.String(40), nullable=False, server_default="pending"),
        sa.Column("metadata", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")),
        sa.Column("error_message", sa.Text()),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint(
            "source_type IN ('github','gitlab','website_url','openapi','prd','user_story','figma','test_import','manual_cases','screen_recording','natural_language')",
            name="ck_input_source_type",
        ),
        sa.CheckConstraint("status IN ('pending','processing','completed','failed')", name="ck_input_source_status"),
    )
    op.create_index("ix_project_input_sources_project_created", "project_input_sources", ["project_id", "created_at"])
    op.create_index("ix_project_input_sources_type", "project_input_sources", ["source_type"])


def downgrade() -> None:
    op.drop_index("ix_project_input_sources_type", table_name="project_input_sources")
    op.drop_index("ix_project_input_sources_project_created", table_name="project_input_sources")
    op.drop_table("project_input_sources")
