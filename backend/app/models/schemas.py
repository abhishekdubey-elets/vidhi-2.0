from datetime import datetime
from enum import Enum
from uuid import UUID, uuid4

from pydantic import BaseModel, Field, HttpUrl


class TestFramework(str, Enum):
    playwright = "playwright"
    cypress = "cypress"
    selenium = "selenium"
    manual = "manual"


class Severity(str, Enum):
    low = "low"
    medium = "medium"
    high = "high"
    critical = "critical"


class GenerateTestsRequest(BaseModel):
    project_id: UUID | None = None
    source_type: str = Field(examples=["prd", "user_story", "url", "openapi", "figma", "video", "image"])
    source: str
    frameworks: list[TestFramework] = [TestFramework.playwright]
    include_security: bool = True
    include_accessibility: bool = True


class GeneratedTest(BaseModel):
    id: UUID = Field(default_factory=uuid4)
    title: str
    framework: TestFramework
    category: str
    priority: str
    code: str
    traceability: list[str] = []


class WebsiteScanRequest(BaseModel):
    url: HttpUrl
    max_depth: int = 5
    authenticated: bool = False


class WebsiteScanResult(BaseModel):
    id: UUID = Field(default_factory=uuid4)
    pages: int
    forms: int
    actions: int
    workflows: list[str]
    coverage_map: dict[str, int]


class ExecutionRequest(BaseModel):
    project_id: UUID
    suite_id: UUID | None = None
    browsers: list[str] = ["chromium", "firefox", "webkit"]
    parallelism: int = 4
    responsive: bool = True


class ExecutionResult(BaseModel):
    id: UUID = Field(default_factory=uuid4)
    status: str
    total: int
    passed: int
    failed: int
    duration_seconds: int
    created_at: datetime = Field(default_factory=datetime.utcnow)


class BugReport(BaseModel):
    id: UUID = Field(default_factory=uuid4)
    title: str
    severity: Severity
    priority: str
    steps_to_reproduce: list[str]
    expected_result: str
    actual_result: str
    artifacts: dict[str, str] = {}


class ReleaseReport(BaseModel):
    release: str
    bugs_fixed: int
    new_bugs: int
    coverage_change: float
    performance_change: str
    risk_score: int
    summary: str
