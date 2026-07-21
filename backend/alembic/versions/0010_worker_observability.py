"""Worker heartbeats + delivery attempt tracking.

Additive: a new `worker_heartbeats` table and one `attempts` column on
`webhook_deliveries` (server default 0). Existing rows and the current worker
keep working unchanged.

Revision ID: 0010_worker_observability
Revises: 0009_repository_webhook
Create Date: 2026-07-21
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0010_worker_observability"
down_revision: str | None = "0009_repository_webhook"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "webhook_deliveries",
        sa.Column("attempts", sa.Integer(), nullable=False, server_default=sa.text("0")),
    )
    op.create_table(
        "worker_heartbeats",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, server_default=sa.text("uuid_generate_v4()")),
        sa.Column("worker_id", sa.String(length=120), nullable=False),
        sa.Column("hostname", sa.String(length=255)),
        sa.Column("pid", sa.Integer()),
        sa.Column("status", sa.String(length=40), nullable=False, server_default="running"),
        sa.Column("concurrency", sa.Integer(), nullable=False, server_default=sa.text("1")),
        sa.Column("jobs_processed", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column("current_task", sa.Text()),
        sa.Column("cpu_percent", sa.Numeric()),
        sa.Column("memory_mb", sa.Numeric()),
        sa.Column("docker_available", sa.Boolean()),
        sa.Column("detail", sa.Text()),
        sa.Column("started_at", sa.DateTime(timezone=True)),
        sa.Column("last_heartbeat_at", sa.DateTime(timezone=True)),
        sa.Column("stopped_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.UniqueConstraint("worker_id", name="uq_worker_heartbeats_worker_id"),
    )


def downgrade() -> None:
    op.drop_table("worker_heartbeats")
    op.drop_column("webhook_deliveries", "attempts")
