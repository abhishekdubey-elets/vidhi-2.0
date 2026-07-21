from datetime import datetime
from uuid import uuid4

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.session import Base


def uuid_pk() -> Mapped[str]:
    return mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid4, server_default=func.uuid_generate_v4())


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False
    )


class User(Base, TimestampMixin):
    __tablename__ = "users"

    id = uuid_pk()
    external_id: Mapped[str | None] = mapped_column(String(255), unique=True)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True, nullable=False)
    name: Mapped[str | None] = mapped_column(String(255))
    avatar_url: Mapped[str | None] = mapped_column(Text)
    password_hash: Mapped[str | None] = mapped_column(Text)
    disabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    memberships: Mapped[list["OrganizationMember"]] = relationship(back_populates="user", cascade="all, delete-orphan")


class Organization(Base, TimestampMixin):
    __tablename__ = "organizations"

    id = uuid_pk()
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    slug: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    plan: Mapped[str] = mapped_column(String(50), default="free", nullable=False)

    members: Mapped[list["OrganizationMember"]] = relationship(back_populates="organization", cascade="all, delete-orphan")
    projects: Mapped[list["Project"]] = relationship(back_populates="organization", cascade="all, delete-orphan")


class OrganizationMember(Base, TimestampMixin):
    __tablename__ = "organization_members"
    __table_args__ = (
        UniqueConstraint("organization_id", "user_id", name="uq_organization_member"),
        CheckConstraint("role IN ('admin','developer','qa_engineer','manager','client')", name="ck_member_role"),
    )

    id = uuid_pk()
    organization_id = mapped_column(UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    user_id = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    role: Mapped[str] = mapped_column(String(40), nullable=False)

    organization: Mapped[Organization] = relationship(back_populates="members")
    user: Mapped[User] = relationship(back_populates="memberships")


class Project(Base, TimestampMixin):
    __tablename__ = "projects"

    id = uuid_pk()
    organization_id = mapped_column(UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    base_url: Mapped[str | None] = mapped_column(Text)
    description: Mapped[str | None] = mapped_column(Text)

    organization: Mapped[Organization] = relationship(back_populates="projects")


class Repository(Base, TimestampMixin):
    __tablename__ = "repositories"

    id = uuid_pk()
    project_id = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    provider: Mapped[str] = mapped_column(String(80), nullable=False)
    url: Mapped[str] = mapped_column(Text, nullable=False)
    default_branch: Mapped[str] = mapped_column(String(255), default="main", nullable=False)
    # Managed webhook state: {hook_id, url, events, active, secret_set,
    # synced_at, last_error}. Empty until a webhook is provisioned. The provider
    # remains the source of truth; this is a cache for fast delete/status.
    webhook: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)


class ProjectInputSource(Base, TimestampMixin):
    __tablename__ = "project_input_sources"
    __table_args__ = (
        CheckConstraint(
            "source_type IN ('github','gitlab','website_url','openapi','prd','user_story','figma','test_import','manual_cases','screen_recording','natural_language')",
            name="ck_input_source_type",
        ),
        CheckConstraint("status IN ('pending','processing','completed','failed')", name="ck_input_source_status"),
    )

    id = uuid_pk()
    project_id = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    source_type: Mapped[str] = mapped_column(String(80), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    uri: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(40), default="pending", nullable=False)
    metadata_json: Mapped[dict] = mapped_column("metadata", JSONB, default=dict, nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text)


class TestCase(Base, TimestampMixin):
    __tablename__ = "test_cases"

    id = uuid_pk()
    project_id = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    title: Mapped[str] = mapped_column(String(500), nullable=False)
    framework: Mapped[str] = mapped_column(String(80), nullable=False)
    category: Mapped[str] = mapped_column(String(80), nullable=False)
    priority: Mapped[str] = mapped_column(String(40), nullable=False)
    status: Mapped[str] = mapped_column(String(40), default="draft", nullable=False)
    code: Mapped[str | None] = mapped_column(Text)
    source_trace: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)


class Execution(Base, TimestampMixin):
    __tablename__ = "executions"

    id = uuid_pk()
    project_id = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    status: Mapped[str] = mapped_column(String(40), nullable=False)
    total_tests: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    passed_tests: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    failed_tests: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    skipped_tests: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    duration_seconds: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    branch: Mapped[str | None] = mapped_column(String(255))
    commit_sha: Mapped[str | None] = mapped_column(String(80))
    browsers: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)


class Screenshot(Base, TimestampMixin):
    __tablename__ = "screenshots"

    id = uuid_pk()
    execution_id = mapped_column(UUID(as_uuid=True), ForeignKey("executions.id", ondelete="CASCADE"), nullable=False)
    storage_url: Mapped[str] = mapped_column(Text, nullable=False)
    diff_score: Mapped[float | None] = mapped_column(Numeric)
    metadata_json: Mapped[dict] = mapped_column("metadata", JSONB, default=dict, nullable=False)


class Video(Base, TimestampMixin):
    __tablename__ = "videos"

    id = uuid_pk()
    execution_id = mapped_column(UUID(as_uuid=True), ForeignKey("executions.id", ondelete="CASCADE"), nullable=False)
    storage_url: Mapped[str] = mapped_column(Text, nullable=False)
    duration_seconds: Mapped[int | None] = mapped_column(Integer)


class BugReport(Base, TimestampMixin):
    __tablename__ = "bug_reports"

    id = uuid_pk()
    project_id = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    execution_id = mapped_column(UUID(as_uuid=True), ForeignKey("executions.id", ondelete="SET NULL"))
    title: Mapped[str] = mapped_column(String(500), nullable=False)
    severity: Mapped[str] = mapped_column(String(40), nullable=False)
    priority: Mapped[str] = mapped_column(String(40), nullable=False)
    status: Mapped[str] = mapped_column(String(40), default="open", nullable=False)
    expected_result: Mapped[str | None] = mapped_column(Text)
    actual_result: Mapped[str | None] = mapped_column(Text)
    steps_to_reproduce: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    artifacts: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)


class AIAnalysis(Base, TimestampMixin):
    __tablename__ = "ai_analysis"

    id = uuid_pk()
    project_id = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(80), nullable=False)
    input_ref: Mapped[str | None] = mapped_column(Text)
    output: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)


class WebsiteScan(Base, TimestampMixin):
    __tablename__ = "website_scans"

    id = uuid_pk()
    project_id = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    url: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(40), nullable=False, default="completed")
    pages_crawled: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    forms_detected: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    buttons_detected: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    dropdowns_detected: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    workflows_detected: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    user_flow_graph: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    application_map: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    coverage_map: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    errors: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)


class Integration(Base, TimestampMixin):
    __tablename__ = "integrations"

    id = uuid_pk()
    organization_id = mapped_column(UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    provider: Mapped[str] = mapped_column(String(80), nullable=False)
    config: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    encrypted_credentials: Mapped[str | None] = mapped_column(Text)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class GitHubAppInstallationAttempt(Base, TimestampMixin):
    __tablename__ = "github_app_installation_attempts"

    id = uuid_pk()
    organization_id = mapped_column(UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    user_id = mapped_column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class WebhookDelivery(Base, TimestampMixin):
    __tablename__ = "webhook_deliveries"
    __table_args__ = (UniqueConstraint("provider", "delivery_id", name="uq_webhook_delivery_provider_id"),)

    id = uuid_pk()
    organization_id = mapped_column(UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="SET NULL"))
    integration_id = mapped_column(UUID(as_uuid=True), ForeignKey("integrations.id", ondelete="SET NULL"))
    provider: Mapped[str] = mapped_column(String(80), nullable=False)
    delivery_id: Mapped[str] = mapped_column(String(255), nullable=False)
    event_type: Mapped[str] = mapped_column(String(120), nullable=False)
    action: Mapped[str | None] = mapped_column(String(120))
    installation_id: Mapped[str | None] = mapped_column(String(80), index=True)
    status: Mapped[str] = mapped_column(String(40), nullable=False, default="received")
    # How many times a worker has started processing this delivery. >1 means it
    # was retried (picked up again after a crash or a released stale lock).
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    payload: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text)
    processed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    project_id = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="SET NULL"))
    repository_id = mapped_column(UUID(as_uuid=True), ForeignKey("repositories.id", ondelete="SET NULL"))
    result: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)


class WorkflowPipeline(Base, TimestampMixin):
    __tablename__ = "workflow_pipelines"

    id = uuid_pk()
    project_id = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    definition: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class ReleaseReport(Base, TimestampMixin):
    __tablename__ = "release_reports"

    id = uuid_pk()
    project_id = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    release: Mapped[str] = mapped_column(String(255), nullable=False)
    summary: Mapped[str | None] = mapped_column(Text)
    risk_score: Mapped[int | None] = mapped_column(Integer)
    metrics: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)


class Notification(Base, TimestampMixin):
    __tablename__ = "notifications"

    id = uuid_pk()
    organization_id = mapped_column(UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Subscription(Base, TimestampMixin):
    __tablename__ = "subscriptions"

    id = uuid_pk()
    organization_id = mapped_column(UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    stripe_customer_id: Mapped[str | None] = mapped_column(String(255))
    stripe_subscription_id: Mapped[str | None] = mapped_column(String(255))
    plan: Mapped[str] = mapped_column(String(80), nullable=False)
    status: Mapped[str] = mapped_column(String(80), nullable=False)


class Invoice(Base, TimestampMixin):
    __tablename__ = "invoices"

    id = uuid_pk()
    subscription_id = mapped_column(UUID(as_uuid=True), ForeignKey("subscriptions.id", ondelete="SET NULL"))
    amount_cents: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(String(10), default="usd", nullable=False)
    status: Mapped[str] = mapped_column(String(80), nullable=False)


class APIKey(Base, TimestampMixin):
    __tablename__ = "api_keys"

    id = uuid_pk()
    organization_id = mapped_column(UUID(as_uuid=True), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    hashed_key: Mapped[str] = mapped_column(Text, nullable=False)
    scopes: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Log(Base, TimestampMixin):
    __tablename__ = "logs"

    id = uuid_pk()
    project_id = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"))
    level: Mapped[str] = mapped_column(String(40), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    context: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)


# ---------------------------------------------------------------------------
# Autonomous execution pipeline
#
# Additive only — nothing above this line changes. An execution plan is one run
# of the pipeline for one repository event, decomposed into resumable steps.
#
# The dependency graph, impact graph and risk assessment live as JSONB on
# ExecutionPlan rather than in their own tables: they are produced together,
# read together as one document, and never queried relationally. Normalising a
# graph into rows would cost a join per node for no benefit.
# ---------------------------------------------------------------------------


class Commit(Base, TimestampMixin):
    __tablename__ = "commits"
    __table_args__ = (UniqueConstraint("repository_id", "sha", name="uq_commits_repository_sha"),)

    id = uuid_pk()
    repository_id = mapped_column(UUID(as_uuid=True), ForeignKey("repositories.id", ondelete="CASCADE"), nullable=False)
    sha: Mapped[str] = mapped_column(String(80), nullable=False)
    branch: Mapped[str | None] = mapped_column(String(255))
    message: Mapped[str | None] = mapped_column(Text)
    author_name: Mapped[str | None] = mapped_column(String(255))
    author_email: Mapped[str | None] = mapped_column(String(320))
    authored_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    changed_files: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)


class PullRequestRecord(Base, TimestampMixin):
    """Stored pull request. Named to avoid clashing with the API read schema."""

    __tablename__ = "pull_requests"
    __table_args__ = (UniqueConstraint("repository_id", "number", name="uq_pull_requests_repository_number"),)

    id = uuid_pk()
    repository_id = mapped_column(UUID(as_uuid=True), ForeignKey("repositories.id", ondelete="CASCADE"), nullable=False)
    number: Mapped[int] = mapped_column(Integer, nullable=False)
    title: Mapped[str | None] = mapped_column(Text)
    url: Mapped[str | None] = mapped_column(Text)
    state: Mapped[str] = mapped_column(String(40), default="open", nullable=False)
    draft: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    author: Mapped[str | None] = mapped_column(String(255))
    base_branch: Mapped[str | None] = mapped_column(String(255))
    head_branch: Mapped[str | None] = mapped_column(String(255))
    review_url: Mapped[str | None] = mapped_column(Text)
    review_posted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ExecutionPlan(Base, TimestampMixin):
    __tablename__ = "execution_plans"

    id = uuid_pk()
    project_id = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    repository_id = mapped_column(UUID(as_uuid=True), ForeignKey("repositories.id", ondelete="SET NULL"))
    execution_id = mapped_column(UUID(as_uuid=True), ForeignKey("executions.id", ondelete="SET NULL"))
    webhook_delivery_id = mapped_column(UUID(as_uuid=True), ForeignKey("webhook_deliveries.id", ondelete="SET NULL"))
    pull_request_id = mapped_column(UUID(as_uuid=True), ForeignKey("pull_requests.id", ondelete="SET NULL"))

    trigger: Mapped[str] = mapped_column(String(40), nullable=False)
    status: Mapped[str] = mapped_column(String(40), default="pending", nullable=False)
    branch: Mapped[str | None] = mapped_column(String(255))
    commit_sha: Mapped[str | None] = mapped_column(String(80))

    strategy: Mapped[str | None] = mapped_column(String(40))
    risk_score: Mapped[int | None] = mapped_column(Integer)
    risk_band: Mapped[str | None] = mapped_column(String(20))

    impact: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    dependency_graph: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    selection: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)

    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    duration_ms: Mapped[int | None] = mapped_column(Integer)
    error_message: Mapped[str | None] = mapped_column(Text)


class ExecutionStep(Base, TimestampMixin):
    """One resumable stage. `sequence` is unique per plan so replays stay ordered."""

    __tablename__ = "execution_steps"
    __table_args__ = (UniqueConstraint("plan_id", "sequence", name="uq_execution_steps_plan_sequence"),)

    id = uuid_pk()
    plan_id = mapped_column(UUID(as_uuid=True), ForeignKey("execution_plans.id", ondelete="CASCADE"), nullable=False)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    sequence: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(40), default="pending", nullable=False)
    attempt: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    duration_ms: Mapped[int | None] = mapped_column(Integer)
    error_message: Mapped[str | None] = mapped_column(Text)
    output: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)


class ExecutionLog(Base, TimestampMixin):
    __tablename__ = "execution_logs"

    id = uuid_pk()
    plan_id = mapped_column(UUID(as_uuid=True), ForeignKey("execution_plans.id", ondelete="CASCADE"), nullable=False)
    step_id = mapped_column(UUID(as_uuid=True), ForeignKey("execution_steps.id", ondelete="CASCADE"))
    level: Mapped[str] = mapped_column(String(20), default="info", nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    context: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)


class ExecutionArtifact(Base, TimestampMixin):
    __tablename__ = "execution_artifacts"

    id = uuid_pk()
    plan_id = mapped_column(UUID(as_uuid=True), ForeignKey("execution_plans.id", ondelete="CASCADE"), nullable=False)
    step_id = mapped_column(UUID(as_uuid=True), ForeignKey("execution_steps.id", ondelete="SET NULL"))
    kind: Mapped[str] = mapped_column(String(40), nullable=False)
    name: Mapped[str | None] = mapped_column(Text)
    storage_url: Mapped[str] = mapped_column(Text, nullable=False)
    content_type: Mapped[str | None] = mapped_column(String(160))
    size_bytes: Mapped[int | None] = mapped_column(Integer)
    # Aliased like ProjectInputSource: `metadata` is reserved on declarative classes.
    metadata_json: Mapped[dict] = mapped_column("metadata", JSONB, default=dict, nullable=False)


class CoverageSnapshot(Base, TimestampMixin):
    __tablename__ = "coverage_snapshots"

    id = uuid_pk()
    plan_id = mapped_column(UUID(as_uuid=True), ForeignKey("execution_plans.id", ondelete="CASCADE"))
    project_id = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    commit_sha: Mapped[str | None] = mapped_column(String(80))
    lines_total: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    lines_covered: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    percent: Mapped[float | None] = mapped_column(Numeric)
    delta_percent: Mapped[float | None] = mapped_column(Numeric)
    per_file: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)


class QualityScore(Base, TimestampMixin):
    """Composite score. `components` holds the explainable breakdown."""

    __tablename__ = "quality_scores"

    id = uuid_pk()
    plan_id = mapped_column(UUID(as_uuid=True), ForeignKey("execution_plans.id", ondelete="CASCADE"))
    project_id = mapped_column(UUID(as_uuid=True), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False)
    score: Mapped[int] = mapped_column(Integer, nullable=False)
    band: Mapped[str] = mapped_column(String(20), nullable=False)
    components: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    summary: Mapped[str | None] = mapped_column(Text)


class SandboxSession(Base, TimestampMixin):
    """Lifecycle of one isolated environment, including whether cleanup ran."""

    __tablename__ = "sandbox_sessions"

    id = uuid_pk()
    plan_id = mapped_column(UUID(as_uuid=True), ForeignKey("execution_plans.id", ondelete="CASCADE"), nullable=False)
    runtime: Mapped[str] = mapped_column(String(40), nullable=False)
    image: Mapped[str | None] = mapped_column(Text)
    external_id: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(40), default="pending", nullable=False)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cleaned_up_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    error_message: Mapped[str | None] = mapped_column(Text)


class WorkerJob(Base, TimestampMixin):
    """
    Durable queue record. `idempotency_key` is unique, so re-delivering the same
    webhook cannot enqueue the same work twice.
    """

    __tablename__ = "worker_jobs"
    __table_args__ = (UniqueConstraint("idempotency_key", name="uq_worker_jobs_idempotency_key"),)

    id = uuid_pk()
    kind: Mapped[str] = mapped_column(String(80), nullable=False)
    idempotency_key: Mapped[str] = mapped_column(String(255), nullable=False)
    plan_id = mapped_column(UUID(as_uuid=True), ForeignKey("execution_plans.id", ondelete="CASCADE"))
    payload: Mapped[dict] = mapped_column(JSONB, default=dict, nullable=False)
    status: Mapped[str] = mapped_column(String(40), default="queued", nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_attempts: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    available_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    locked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    locked_by: Mapped[str | None] = mapped_column(String(255))
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    error_message: Mapped[str | None] = mapped_column(Text)


class WorkerHeartbeat(Base, TimestampMixin):
    """
    Liveness and telemetry for one worker process. Upserted by the worker every
    few seconds; the API derives "alive / stale / stopped" from how fresh
    `last_heartbeat_at` is. Resource fields are nullable — they are only
    populated when psutil is installed, never fabricated.
    """

    __tablename__ = "worker_heartbeats"
    __table_args__ = (UniqueConstraint("worker_id", name="uq_worker_heartbeats_worker_id"),)

    id = uuid_pk()
    worker_id: Mapped[str] = mapped_column(String(120), nullable=False)
    hostname: Mapped[str | None] = mapped_column(String(255))
    pid: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(40), default="running", nullable=False)
    concurrency: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    jobs_processed: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    current_task: Mapped[str | None] = mapped_column(Text)
    cpu_percent: Mapped[float | None] = mapped_column(Numeric)
    memory_mb: Mapped[float | None] = mapped_column(Numeric)
    docker_available: Mapped[bool | None] = mapped_column(Boolean)
    detail: Mapped[str | None] = mapped_column(Text)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_heartbeat_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    stopped_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
