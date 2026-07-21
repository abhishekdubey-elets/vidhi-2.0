"""Managed webhook state on repositories.

Purely additive: adds one JSONB column with a server default so existing rows
and the current API keep working unchanged.

Revision ID: 0009_repository_webhook
Revises: 0008_execution_pipeline
Create Date: 2026-07-21
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0009_repository_webhook"
down_revision: str | None = "0008_execution_pipeline"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "repositories",
        sa.Column(
            "webhook",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
    )


def downgrade() -> None:
    op.drop_column("repositories", "webhook")
