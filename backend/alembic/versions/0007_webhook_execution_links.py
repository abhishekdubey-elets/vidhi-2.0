"""Link webhook deliveries to QA resources and processing outcomes.

Revision ID: 0007_webhook_links
Revises: 0006_github_app_hooks
Create Date: 2026-07-19
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0007_webhook_links"
down_revision: str | None = "0006_github_app_hooks"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("webhook_deliveries", sa.Column("project_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("projects.id", ondelete="SET NULL")))
    op.add_column("webhook_deliveries", sa.Column("repository_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("repositories.id", ondelete="SET NULL")))
    op.add_column("webhook_deliveries", sa.Column("result", postgresql.JSONB(), nullable=False, server_default=sa.text("'{}'::jsonb")))
    op.create_index("ix_webhook_deliveries_project_id", "webhook_deliveries", ["project_id"])
    op.create_index("ix_webhook_deliveries_repository_id", "webhook_deliveries", ["repository_id"])


def downgrade() -> None:
    op.drop_index("ix_webhook_deliveries_repository_id", table_name="webhook_deliveries")
    op.drop_index("ix_webhook_deliveries_project_id", table_name="webhook_deliveries")
    op.drop_column("webhook_deliveries", "result")
    op.drop_column("webhook_deliveries", "repository_id")
    op.drop_column("webhook_deliveries", "project_id")
