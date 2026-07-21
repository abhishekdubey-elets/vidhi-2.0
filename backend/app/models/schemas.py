from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class UserRead(ORMModel):
    id: UUID
    email: str
    name: str | None = None
    avatar_url: str | None = None
    disabled: bool
    created_at: datetime


class OrganizationRead(ORMModel):
    id: UUID
    name: str
    slug: str
    plan: str
    created_at: datetime


class SignupRequest(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=8, max_length=256)
    name: str | None = Field(default=None, max_length=255)
    organization_name: str = Field(min_length=1, max_length=255)


class LoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=256)
    organization_slug: str | None = Field(default=None, max_length=255)


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_at: datetime
    user: UserRead
    organization: OrganizationRead
    role: str


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    base_url: str | None = None
    description: str | None = None


class ProjectRead(ORMModel):
    id: UUID
    organization_id: UUID
    name: str
    base_url: str | None = None
    description: str | None = None
    created_at: datetime
    updated_at: datetime


class TestCaseCreate(BaseModel):
    title: str = Field(min_length=1, max_length=500)
    framework: str = Field(min_length=1, max_length=80)
    category: str = Field(min_length=1, max_length=80)
    priority: str = Field(min_length=1, max_length=40)
    status: str = Field(default="draft", max_length=40)
    code: str | None = None
    source_trace: dict = Field(default_factory=dict)


class TestCaseRead(ORMModel):
    id: UUID
    project_id: UUID
    title: str
    framework: str
    category: str
    priority: str
    status: str
    code: str | None = None
    source_trace: dict
    created_at: datetime
    updated_at: datetime


class ProjectInputSourceCreate(BaseModel):
    source_type: str = Field(max_length=80)
    name: str = Field(min_length=1, max_length=255)
    uri: str | None = None
    status: str = Field(default="pending", max_length=40)
    metadata: dict = Field(default_factory=dict)


class ProjectInputSourceRead(ORMModel):
    id: UUID
    project_id: UUID
    source_type: str
    name: str
    uri: str | None = None
    status: str
    metadata_json: dict = Field(serialization_alias="metadata")
    error_message: str | None = None
    created_at: datetime
    updated_at: datetime


class ExecutionCreate(BaseModel):
    status: str = Field(max_length=40)
    total_tests: int = 0
    passed_tests: int = 0
    failed_tests: int = 0
    skipped_tests: int = 0
    duration_seconds: int = 0
    branch: str | None = None
    commit_sha: str | None = None
    browsers: list[str] = Field(default_factory=list)


class ExecutionRead(ORMModel):
    id: UUID
    project_id: UUID
    status: str
    total_tests: int
    passed_tests: int
    failed_tests: int
    skipped_tests: int
    duration_seconds: int
    branch: str | None = None
    commit_sha: str | None = None
    browsers: list[str]
    created_at: datetime
    updated_at: datetime


class ScreenshotRead(ORMModel):
    id: UUID
    execution_id: UUID
    storage_url: str
    diff_score: float | None = None
    # Must mirror the ORM attribute name, not the column name. The column is
    # called "metadata", but `Screenshot.metadata_json` is what holds the JSONB
    # value — `getattr(row, "metadata")` on a declarative instance resolves to
    # SQLAlchemy's `Base.metadata`, which fails validation and 500s the route.
    # The alias keeps the wire format as "metadata".
    metadata_json: dict = Field(serialization_alias="metadata")
    created_at: datetime
    updated_at: datetime


class BugReportCreate(BaseModel):
    execution_id: UUID | None = None
    title: str = Field(min_length=1, max_length=500)
    severity: str = Field(max_length=40)
    priority: str = Field(max_length=40)
    status: str = Field(default="open", max_length=40)
    expected_result: str | None = None
    actual_result: str | None = None
    steps_to_reproduce: list[str] = Field(default_factory=list)
    artifacts: dict = Field(default_factory=dict)


class BugReportRead(ORMModel):
    id: UUID
    project_id: UUID
    execution_id: UUID | None = None
    title: str
    severity: str
    priority: str
    status: str
    expected_result: str | None = None
    actual_result: str | None = None
    steps_to_reproduce: list[str]
    artifacts: dict
    created_at: datetime
    updated_at: datetime


class AIAnalysisRead(ORMModel):
    id: UUID
    project_id: UUID | None = None
    kind: str
    input_ref: str | None = None
    output: dict
    created_at: datetime
    updated_at: datetime


class AITestGenerationRequest(BaseModel):
    context: str = Field(min_length=1, max_length=50_000)
    source_name: str = Field(default="Natural language requirement", min_length=1, max_length=255)
    framework: str = Field(default="playwright", min_length=1, max_length=80)
    categories: list[str] = Field(default_factory=lambda: ["functional", "regression", "smoke", "negative", "boundary"])


class AITestGenerationResult(BaseModel):
    input_source: ProjectInputSourceRead
    analysis: AIAnalysisRead
    created_test_cases: list[TestCaseRead]


class OpenAPIImportRequest(BaseModel):
    url: str | None = None
    content: str | None = None
    source_name: str = Field(default="OpenAPI specification", max_length=255)
    default_framework: str = Field(default="playwright", max_length=80)


class OpenAPIImportResult(BaseModel):
    input_source: ProjectInputSourceRead
    created_test_cases: list[TestCaseRead]
    operation_count: int


class WorkflowPipelineCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    definition: dict = Field(default_factory=dict)
    enabled: bool = True


class WorkflowPipelineRead(ORMModel):
    id: UUID
    project_id: UUID
    name: str
    definition: dict
    enabled: bool
    created_at: datetime
    updated_at: datetime


class ReleaseReportCreate(BaseModel):
    release: str = Field(min_length=1, max_length=255)
    summary: str | None = None
    risk_score: int | None = Field(default=None, ge=0, le=100)
    metrics: dict = Field(default_factory=dict)


class ReleaseReportRead(ORMModel):
    id: UUID
    project_id: UUID
    release: str
    summary: str | None = None
    risk_score: int | None = None
    metrics: dict
    created_at: datetime
    updated_at: datetime


class IntegrationCreate(BaseModel):
    provider: str = Field(min_length=1, max_length=80)
    config: dict = Field(default_factory=dict)
    enabled: bool = True


class IntegrationRead(ORMModel):
    id: UUID
    organization_id: UUID
    provider: str
    config: dict
    enabled: bool
    created_at: datetime
    updated_at: datetime


class GitHubAuthorizationRead(BaseModel):
    authorization_url: str


class GitLabAuthorizationRead(BaseModel):
    authorization_url: str


class GitHubAppInstallationUrlRead(BaseModel):
    installation_url: str


class GitHubAppStatusRead(BaseModel):
    configured: bool
    installed: bool
    installation_id: str | None = None
    account_login: str | None = None
    account_type: str | None = None
    webhook_events_received: int = 0
    latest_webhook_event: str | None = None
    latest_webhook_at: datetime | None = None


class GitHubRepositoryRead(BaseModel):
    id: int
    full_name: str
    html_url: str
    clone_url: str
    default_branch: str
    private: bool


class GitHubPullRequestRead(BaseModel):
    repository_id: UUID
    repository_url: str
    number: int
    title: str
    url: str
    state: str
    draft: bool
    author: str | None = None
    base_branch: str | None = None
    head_branch: str | None = None
    updated_at: datetime | None = None
    created_at: datetime | None = None


class RepositoryCreate(BaseModel):
    provider: str = Field(min_length=1, max_length=80)
    full_name: str = Field(min_length=1, max_length=500)


class RepositoryRead(ORMModel):
    id: UUID
    project_id: UUID
    provider: str
    url: str
    default_branch: str
    created_at: datetime
    updated_at: datetime


class RepositoryWebhookRead(BaseModel):
    """Live status of a repository's managed webhook."""

    provider: str
    configured: bool
    callback_url: str | None = None
    hook_id: int | None = None
    active: bool = False
    events: list[str] = Field(default_factory=list)
    triggers: list[str] = Field(default_factory=list)
    secret_configured: bool = False
    # healthy | unreachable | invalid_secret | no_deliveries | not_configured | error
    status: str
    message: str = ""
    last_delivery_at: datetime | None = None
    last_success_at: datetime | None = None
    last_failure_at: datetime | None = None
    failure_reason: str | None = None


class WebhookRedeliverRequest(BaseModel):
    delivery_id: int | None = None


class WebhookSyncRequest(BaseModel):
    """Which repository events should trigger the pipeline: push, pull_request, merge."""

    triggers: list[str] | None = None


class WorkerRead(BaseModel):
    worker_id: str
    hostname: str | None = None
    pid: int | None = None
    status: str
    liveness: str  # alive | stale | stopped
    concurrency: int
    jobs_processed: int
    current_task: str | None = None
    cpu_percent: float | None = None
    memory_mb: float | None = None
    docker_available: bool | None = None
    detail: str | None = None
    started_at: datetime | None = None
    last_heartbeat_at: datetime | None = None
    heartbeat_age_seconds: float | None = None


class WorkersSummaryRead(BaseModel):
    total: int
    alive: int
    stale: int
    stopped: int
    workers: list[WorkerRead]


class QueueMetricsRead(BaseModel):
    queued: int
    running: int
    completed: int
    failed: int
    retried: int
    dead_letters: int
    total: int
    by_status: dict


class DiagnosticCheckRead(BaseModel):
    key: str
    label: str
    status: str  # ok | warn | error | unknown
    detail: str
    value: str | None = None


class DiagnosticsReportRead(BaseModel):
    status: str
    checks: list[DiagnosticCheckRead]
    last_activity: dict


class GitHubBranchRead(BaseModel):
    name: str
    protected: bool


class RepositoryAnalysisRequest(BaseModel):
    branch: str | None = Field(default=None, max_length=255)
    generate_test_cases: bool = True


class RepositoryAnalysisResult(BaseModel):
    analysis: AIAnalysisRead
    created_test_cases: list[TestCaseRead]


class RepositoryAnalysisSummary(BaseModel):
    analysis: AIAnalysisRead | None = None


class DashboardMetrics(BaseModel):
    total_test_cases: int
    active_test_cases: int
    total_executions: int
    total_executed_tests: int
    passed_tests: int
    failed_tests: int
    pass_rate: float | None
    total_duration_seconds: int
    total_bug_reports: int
    open_bug_reports: int


# ---------------------------------------------------------------------------
# Execution pipeline reads
#
# These endpoints accept limit/offset and return a paginated envelope, unlike
# the older list routes which return bare arrays. A plan's logs are unbounded —
# a single run can emit thousands of lines — so returning everything was never
# an option here, and a client cannot page without knowing the total.
# ---------------------------------------------------------------------------


class ExecutionStepRead(ORMModel):
    id: UUID
    plan_id: UUID
    name: str
    sequence: int
    status: str
    attempt: int
    started_at: datetime | None = None
    finished_at: datetime | None = None
    duration_ms: int | None = None
    error_message: str | None = None
    output: dict
    created_at: datetime


class ExecutionLogRead(ORMModel):
    id: UUID
    plan_id: UUID
    step_id: UUID | None = None
    level: str
    message: str
    context: dict
    created_at: datetime


class SandboxSessionRead(ORMModel):
    id: UUID
    plan_id: UUID
    runtime: str
    image: str | None = None
    external_id: str | None = None
    status: str
    started_at: datetime | None = None
    finished_at: datetime | None = None
    cleaned_up_at: datetime | None = None
    error_message: str | None = None


class ExecutionArtifactRead(ORMModel):
    id: UUID
    plan_id: UUID
    step_id: UUID | None = None
    kind: str
    name: str | None = None
    storage_url: str
    content_type: str | None = None
    size_bytes: int | None = None
    metadata_json: dict = Field(serialization_alias="metadata")
    created_at: datetime


class ExecutionPlanRead(ORMModel):
    """Plan summary. Excludes the graph blobs, which the detail route carries."""

    id: UUID
    project_id: UUID
    repository_id: UUID | None = None
    execution_id: UUID | None = None
    webhook_delivery_id: UUID | None = None
    pull_request_id: UUID | None = None
    trigger: str
    status: str
    branch: str | None = None
    commit_sha: str | None = None
    strategy: str | None = None
    risk_score: int | None = None
    risk_band: str | None = None
    started_at: datetime | None = None
    finished_at: datetime | None = None
    duration_ms: int | None = None
    error_message: str | None = None
    created_at: datetime
    updated_at: datetime


class QualityScoreRead(ORMModel):
    id: UUID
    plan_id: UUID | None = None
    project_id: UUID
    score: int
    band: str
    components: dict
    summary: str | None = None
    created_at: datetime


class ExecutionPlanDetailRead(ExecutionPlanRead):
    """Adds the analysis blobs and the plan's steps and sandbox sessions."""

    impact: dict
    dependency_graph: dict
    selection: dict
    steps: list[ExecutionStepRead] = []
    sandbox_sessions: list[SandboxSessionRead] = []
    quality: QualityScoreRead | None = None


class TimelineEntryRead(BaseModel):
    kind: str
    name: str
    status: str | None = None
    at: datetime | None = None
    finished_at: datetime | None = None
    duration_ms: int | None = None
    sequence: int | None = None
    message: str | None = None
    level: str | None = None
    detail: dict = Field(default_factory=dict)


class ExecutionTimelineRead(BaseModel):
    plan_id: UUID
    entries: list[TimelineEntryRead]
    summary: dict


class ExecutionPlanPage(BaseModel):
    items: list[ExecutionPlanRead]
    total: int
    limit: int
    offset: int


class ExecutionLogPage(BaseModel):
    items: list[ExecutionLogRead]
    total: int
    limit: int
    offset: int
