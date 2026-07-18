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


class WebsiteScanCreate(BaseModel):
    url: str = Field(min_length=1)
    max_pages: int = Field(default=50, ge=1, le=250)
    max_depth: int = Field(default=4, ge=0, le=10)


class WebsiteScanRead(ORMModel):
    id: UUID
    project_id: UUID
    url: str
    status: str
    pages_crawled: int
    forms_detected: int
    buttons_detected: int
    dropdowns_detected: int
    workflows_detected: int
    user_flow_graph: dict
    application_map: dict
    coverage_map: dict
    errors: list
    created_at: datetime
    updated_at: datetime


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
