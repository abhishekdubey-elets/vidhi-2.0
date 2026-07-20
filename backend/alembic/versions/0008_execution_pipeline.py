"""Autonomous execution pipeline tables.

Purely additive: no existing table or column is altered or dropped, so the
current API and worker continue to run unchanged against this revision.

Revision ID: 0008_execution_pipeline
Revises: 0007_webhook_links
Create Date: 2026-07-20
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0008_execution_pipeline"
down_revision: str | None = "0007_webhook_links"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _id() -> sa.Column:
    return sa.Column(
        "id",
        postgresql.UUID(as_uuid=True),
        primary_key=True,
        server_default=sa.text("uuid_generate_v4()"),
    )


def _timestamps() -> list[sa.Column]:
    return [
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    ]


def _json(name: str, default: str = "'{}'::jsonb") -> sa.Column:
    return sa.Column(name, postgresql.JSONB(), nullable=False, server_default=sa.text(default))


def upgrade() -> None:
    op.create_table(
        "commits",
        _id(),
        sa.Column("repository_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("repositories.id", ondelete="CASCADE"), nullable=False),
        sa.Column("sha", sa.String(80), nullable=False),
        sa.Column("branch", sa.String(255)),
        sa.Column("message", sa.Text()),
        sa.Column("author_name", sa.String(255)),
        sa.Column("author_email", sa.String(320)),
        sa.Column("authored_at", sa.DateTime(timezone=True)),
        _json("changed_files", "'[]'::jsonb"),
        *_timestamps(),
        sa.UniqueConstraint("repository_id", "sha", name="uq_commits_repository_sha"),
    )
    op.create_index("ix_commits_repository_id", "commits", ["repository_id"])

    op.create_table(
        "pull_requests",
        _id(),
        sa.Column("repository_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("repositories.id", ondelete="CASCADE"), nullable=False),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("title", sa.Text()),
        sa.Column("url", sa.Text()),
        sa.Column("state", sa.String(40), nullable=False, server_default="open"),
        sa.Column("draft", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("author", sa.String(255)),
        sa.Column("base_branch", sa.String(255)),
        sa.Column("head_branch", sa.String(255)),
        sa.Column("review_url", sa.Text()),
        sa.Column("review_posted_at", sa.DateTime(timezone=True)),
        *_timestamps(),
        sa.UniqueConstraint("repository_id", "number", name="uq_pull_requests_repository_number"),
    )
    op.create_index("ix_pull_requests_repository_id", "pull_requests", ["repository_id"])

    op.create_table(
        "execution_plans",
        _id(),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("repository_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("repositories.id", ondelete="SET NULL")),
        sa.Column("execution_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("executions.id", ondelete="SET NULL")),
        sa.Column("webhook_delivery_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("webhook_deliveries.id", ondelete="SET NULL")),
        sa.Column("pull_request_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("pull_requests.id", ondelete="SET NULL")),
        sa.Column("trigger", sa.String(40), nullable=False),
        sa.Column("status", sa.String(40), nullable=False, server_default="pending"),
        sa.Column("branch", sa.String(255)),
        sa.Column("commit_sha", sa.String(80)),
        sa.Column("strategy", sa.String(40)),
        sa.Column("risk_score", sa.Integer()),
        sa.Column("risk_band", sa.String(20)),
        _json("impact"),
        _json("dependency_graph"),
        _json("selection"),
        sa.Column("started_at", sa.DateTime(timezone=True)),
        sa.Column("finished_at", sa.DateTime(timezone=True)),
        sa.Column("duration_ms", sa.Integer()),
        sa.Column("error_message", sa.Text()),
        *_timestamps(),
    )
    op.create_index("ix_execution_plans_project_id", "execution_plans", ["project_id"])
    op.create_index("ix_execution_plans_repository_id", "execution_plans", ["repository_id"])
    op.create_index("ix_execution_plans_status", "execution_plans", ["status"])
    # Dashboard timelines read newest-first per project.
    op.create_index("ix_execution_plans_project_created", "execution_plans", ["project_id", "created_at"])

    op.create_table(
        "execution_steps",
        _id(),
        sa.Column("plan_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("execution_plans.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("sequence", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(40), nullable=False, server_default="pending"),
        sa.Column("attempt", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("started_at", sa.DateTime(timezone=True)),
        sa.Column("finished_at", sa.DateTime(timezone=True)),
        sa.Column("duration_ms", sa.Integer()),
        sa.Column("error_message", sa.Text()),
        _json("output"),
        *_timestamps(),
        sa.UniqueConstraint("plan_id", "sequence", name="uq_execution_steps_plan_sequence"),
    )
    op.create_index("ix_execution_steps_plan_id", "execution_steps", ["plan_id"])

    op.create_table(
        "execution_logs",
        _id(),
        sa.Column("plan_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("execution_plans.id", ondelete="CASCADE"), nullable=False),
        sa.Column("step_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("execution_steps.id", ondelete="CASCADE")),
        sa.Column("level", sa.String(20), nullable=False, server_default="info"),
        sa.Column("message", sa.Text(), nullable=False),
        _json("context"),
        *_timestamps(),
    )
    # Live log tailing streams a plan's lines in creation order.
    op.create_index("ix_execution_logs_plan_created", "execution_logs", ["plan_id", "created_at"])

    op.create_table(
        "execution_artifacts",
        _id(),
        sa.Column("plan_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("execution_plans.id", ondelete="CASCADE"), nullable=False),
        sa.Column("step_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("execution_steps.id", ondelete="SET NULL")),
        sa.Column("kind", sa.String(40), nullable=False),
        sa.Column("name", sa.Text()),
        sa.Column("storage_url", sa.Text(), nullable=False),
        sa.Column("content_type", sa.String(160)),
        sa.Column("size_bytes", sa.Integer()),
        _json("metadata"),
        *_timestamps(),
    )
    op.create_index("ix_execution_artifacts_plan_id", "execution_artifacts", ["plan_id"])

    op.create_table(
        "coverage_snapshots",
        _id(),
        sa.Column("plan_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("execution_plans.id", ondelete="CASCADE")),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("commit_sha", sa.String(80)),
        sa.Column("lines_total", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("lines_covered", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("percent", sa.Numeric()),
        sa.Column("delta_percent", sa.Numeric()),
        _json("per_file"),
        *_timestamps(),
    )
    op.create_index("ix_coverage_snapshots_project_created", "coverage_snapshots", ["project_id", "created_at"])

    op.create_table(
        "quality_scores",
        _id(),
        sa.Column("plan_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("execution_plans.id", ondelete="CASCADE")),
        sa.Column("project_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("score", sa.Integer(), nullable=False),
        sa.Column("band", sa.String(20), nullable=False),
        _json("components"),
        sa.Column("summary", sa.Text()),
        *_timestamps(),
    )
    op.create_index("ix_quality_scores_project_created", "quality_scores", ["project_id", "created_at"])

    op.create_table(
        "sandbox_sessions",
        _id(),
        sa.Column("plan_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("execution_plans.id", ondelete="CASCADE"), nullable=False),
        sa.Column("runtime", sa.String(40), nullable=False),
        sa.Column("image", sa.Text()),
        sa.Column("external_id", sa.Text()),
        sa.Column("status", sa.String(40), nullable=False, server_default="pending"),
        sa.Column("started_at", sa.DateTime(timezone=True)),
        sa.Column("finished_at", sa.DateTime(timezone=True)),
        sa.Column("cleaned_up_at", sa.DateTime(timezone=True)),
        sa.Column("error_message", sa.Text()),
        *_timestamps(),
    )
    # Leaked-sandbox sweep: find non-terminal sessions that never cleaned up.
    op.create_index("ix_sandbox_sessions_status", "sandbox_sessions", ["status"])

    op.create_table(
        "worker_jobs",
        _id(),
        sa.Column("kind", sa.String(80), nullable=False),
        sa.Column("idempotency_key", sa.String(255), nullable=False),
        sa.Column("plan_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("execution_plans.id", ondelete="CASCADE")),
        _json("payload"),
        sa.Column("status", sa.String(40), nullable=False, server_default="queued"),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("max_attempts", sa.Integer(), nullable=False, server_default="3"),
        sa.Column("available_at", sa.DateTime(timezone=True)),
        sa.Column("locked_at", sa.DateTime(timezone=True)),
        sa.Column("locked_by", sa.String(255)),
        sa.Column("cancelled_at", sa.DateTime(timezone=True)),
        sa.Column("error_message", sa.Text()),
        *_timestamps(),
        sa.UniqueConstraint("idempotency_key", name="uq_worker_jobs_idempotency_key"),
    )
    # Claim query: oldest queued job that is due.
    op.create_index("ix_worker_jobs_status_available", "worker_jobs", ["status", "available_at"])


def downgrade() -> None:
    op.drop_table("worker_jobs")
    op.drop_table("sandbox_sessions")
    op.drop_table("quality_scores")
    op.drop_table("coverage_snapshots")
    op.drop_table("execution_artifacts")
    op.drop_table("execution_logs")
    op.drop_table("execution_steps")
    op.drop_table("execution_plans")
    op.drop_table("pull_requests")
    op.drop_table("commits")
