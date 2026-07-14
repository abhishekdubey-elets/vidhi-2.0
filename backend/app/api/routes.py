from fastapi import APIRouter

from app.models.schemas import (
    BugReport,
    ExecutionRequest,
    ExecutionResult,
    GenerateTestsRequest,
    GeneratedTest,
    ReleaseReport,
    WebsiteScanRequest,
    WebsiteScanResult,
)
from app.services.ai import AITestService
from app.services.executor import TestExecutorService
from app.services.scanner import WebsiteScannerService

router = APIRouter()
ai_service = AITestService()
scanner_service = WebsiteScannerService()
executor_service = TestExecutorService()


@router.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@router.post("/ai/generate-tests", response_model=list[GeneratedTest])
async def generate_tests(payload: GenerateTestsRequest) -> list[GeneratedTest]:
    return await ai_service.generate_tests(payload)


@router.post("/scanner/website", response_model=WebsiteScanResult)
async def scan_website(payload: WebsiteScanRequest) -> WebsiteScanResult:
    return await scanner_service.scan(payload)


@router.post("/executions", response_model=ExecutionResult)
async def execute_tests(payload: ExecutionRequest) -> ExecutionResult:
    return await executor_service.execute(payload)


@router.post("/executions/{execution_id}/bug-report", response_model=BugReport)
async def create_bug_report(execution_id: str) -> BugReport:
    return await executor_service.create_bug_report(execution_id)


@router.get("/reports/release/{release}", response_model=ReleaseReport)
async def release_report(release: str) -> ReleaseReport:
    return ReleaseReport(
        release=release,
        bugs_fixed=38,
        new_bugs=6,
        coverage_change=9.4,
        performance_change="-180ms LCP",
        risk_score=12,
        summary="Low-risk release with one high-priority cart visual regression pending verification.",
    )
