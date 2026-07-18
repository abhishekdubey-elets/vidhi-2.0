from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import Principal, get_current_principal, require_roles
from app.db.models import (
    AIAnalysis,
    BugReport,
    Execution,
    Integration,
    OrganizationMember,
    Project,
    ReleaseReport,
    TestCase,
    User,
    WebsiteScan,
    WorkflowPipeline,
)
from app.db.session import get_session
from app.models.schemas import (
    AIAnalysisRead,
    BugReportCreate,
    BugReportRead,
    DashboardMetrics,
    ExecutionCreate,
    ExecutionRead,
    IntegrationCreate,
    IntegrationRead,
    ProjectCreate,
    ProjectRead,
    ReleaseReportCreate,
    ReleaseReportRead,
    TestCaseCreate,
    TestCaseRead,
    UserRead,
    WebsiteScanCreate,
    WebsiteScanRead,
    WorkflowPipelineCreate,
    WorkflowPipelineRead,
)
from app.services.scanner import WebsiteScanner

router = APIRouter()


@router.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


async def ensure_project(session: AsyncSession, project_id: UUID, organization_id: UUID) -> Project:
    result = await session.execute(select(Project).where(Project.id == project_id, Project.organization_id == organization_id))
    project = result.scalar_one_or_none()
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    return project


@router.get("/me", response_model=UserRead)
async def me(principal: Principal = Depends(get_current_principal)) -> UserRead:
    return UserRead.model_validate(principal.user)


@router.get("/users", response_model=list[UserRead])
async def list_users(
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> list[UserRead]:
    result = await session.execute(
        select(User)
        .join(OrganizationMember, OrganizationMember.user_id == User.id)
        .where(OrganizationMember.organization_id == principal.organization_id)
        .order_by(User.created_at.desc())
    )
    return [UserRead.model_validate(user) for user in result.scalars().all()]


@router.get("/projects", response_model=list[ProjectRead])
async def list_projects(
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> list[ProjectRead]:
    result = await session.execute(
        select(Project).where(Project.organization_id == principal.organization_id).order_by(Project.created_at.desc())
    )
    return [ProjectRead.model_validate(project) for project in result.scalars().all()]


@router.post("/projects", response_model=ProjectRead, status_code=status.HTTP_201_CREATED)
async def create_project(
    payload: ProjectCreate,
    principal: Principal = Depends(require_roles("admin", "manager", "qa_engineer", "developer")),
    session: AsyncSession = Depends(get_session),
) -> ProjectRead:
    project = Project(organization_id=principal.organization_id, **payload.model_dump())
    session.add(project)
    await session.commit()
    await session.refresh(project)
    return ProjectRead.model_validate(project)


@router.get("/projects/{project_id}", response_model=ProjectRead)
async def get_project(
    project_id: UUID,
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> ProjectRead:
    return ProjectRead.model_validate(await ensure_project(session, project_id, principal.organization_id))


@router.delete("/projects/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_project(
    project_id: UUID,
    principal: Principal = Depends(require_roles("admin", "manager")),
    session: AsyncSession = Depends(get_session),
) -> None:
    project = await ensure_project(session, project_id, principal.organization_id)
    await session.delete(project)
    await session.commit()


@router.get("/projects/{project_id}/dashboard", response_model=DashboardMetrics)
async def dashboard_metrics(
    project_id: UUID,
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> DashboardMetrics:
    await ensure_project(session, project_id, principal.organization_id)

    test_counts = await session.execute(
        select(
            func.count(TestCase.id),
            func.count(case((TestCase.status == "active", 1))),
        ).where(TestCase.project_id == project_id)
    )
    total_tests, active_tests = test_counts.one()

    execution_counts = await session.execute(
        select(
            func.count(Execution.id),
            func.coalesce(func.sum(Execution.total_tests), 0),
            func.coalesce(func.sum(Execution.passed_tests), 0),
            func.coalesce(func.sum(Execution.failed_tests), 0),
            func.coalesce(func.sum(Execution.duration_seconds), 0),
        ).where(Execution.project_id == project_id)
    )
    total_runs, total_run_tests, passed_tests, failed_tests, duration_seconds = execution_counts.one()

    bug_counts = await session.execute(
        select(
            func.count(BugReport.id),
            func.count(case((BugReport.status == "open", 1))),
        ).where(BugReport.project_id == project_id)
    )
    total_bugs, open_bugs = bug_counts.one()

    pass_rate = None
    if total_run_tests:
        pass_rate = round((passed_tests / total_run_tests) * 100, 2)

    return DashboardMetrics(
        total_test_cases=total_tests,
        active_test_cases=active_tests,
        total_executions=total_runs,
        total_executed_tests=total_run_tests,
        passed_tests=passed_tests,
        failed_tests=failed_tests,
        pass_rate=pass_rate,
        total_duration_seconds=duration_seconds,
        total_bug_reports=total_bugs,
        open_bug_reports=open_bugs,
    )


@router.get("/projects/{project_id}/test-cases", response_model=list[TestCaseRead])
async def list_test_cases(
    project_id: UUID,
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> list[TestCaseRead]:
    await ensure_project(session, project_id, principal.organization_id)
    result = await session.execute(select(TestCase).where(TestCase.project_id == project_id).order_by(TestCase.created_at.desc()))
    return [TestCaseRead.model_validate(row) for row in result.scalars().all()]


@router.post("/projects/{project_id}/test-cases", response_model=TestCaseRead, status_code=status.HTTP_201_CREATED)
async def create_test_case(
    project_id: UUID,
    payload: TestCaseCreate,
    principal: Principal = Depends(require_roles("admin", "manager", "qa_engineer", "developer")),
    session: AsyncSession = Depends(get_session),
) -> TestCaseRead:
    await ensure_project(session, project_id, principal.organization_id)
    test_case = TestCase(project_id=project_id, **payload.model_dump())
    session.add(test_case)
    await session.commit()
    await session.refresh(test_case)
    return TestCaseRead.model_validate(test_case)


@router.get("/projects/{project_id}/executions", response_model=list[ExecutionRead])
async def list_executions(
    project_id: UUID,
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> list[ExecutionRead]:
    await ensure_project(session, project_id, principal.organization_id)
    result = await session.execute(select(Execution).where(Execution.project_id == project_id).order_by(Execution.created_at.desc()))
    return [ExecutionRead.model_validate(row) for row in result.scalars().all()]


@router.post("/projects/{project_id}/executions", response_model=ExecutionRead, status_code=status.HTTP_201_CREATED)
async def create_execution(
    project_id: UUID,
    payload: ExecutionCreate,
    principal: Principal = Depends(require_roles("admin", "manager", "qa_engineer", "developer")),
    session: AsyncSession = Depends(get_session),
) -> ExecutionRead:
    await ensure_project(session, project_id, principal.organization_id)
    execution = Execution(project_id=project_id, **payload.model_dump())
    session.add(execution)
    await session.commit()
    await session.refresh(execution)
    return ExecutionRead.model_validate(execution)


@router.get("/projects/{project_id}/bug-reports", response_model=list[BugReportRead])
async def list_bug_reports(
    project_id: UUID,
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> list[BugReportRead]:
    await ensure_project(session, project_id, principal.organization_id)
    result = await session.execute(select(BugReport).where(BugReport.project_id == project_id).order_by(BugReport.created_at.desc()))
    return [BugReportRead.model_validate(row) for row in result.scalars().all()]


@router.post("/projects/{project_id}/bug-reports", response_model=BugReportRead, status_code=status.HTTP_201_CREATED)
async def create_bug_report(
    project_id: UUID,
    payload: BugReportCreate,
    principal: Principal = Depends(require_roles("admin", "manager", "qa_engineer", "developer")),
    session: AsyncSession = Depends(get_session),
) -> BugReportRead:
    await ensure_project(session, project_id, principal.organization_id)
    bug_report = BugReport(project_id=project_id, **payload.model_dump())
    session.add(bug_report)
    await session.commit()
    await session.refresh(bug_report)
    return BugReportRead.model_validate(bug_report)


@router.get("/projects/{project_id}/ai-analysis", response_model=list[AIAnalysisRead])
async def list_ai_analysis(
    project_id: UUID,
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> list[AIAnalysisRead]:
    await ensure_project(session, project_id, principal.organization_id)
    result = await session.execute(select(AIAnalysis).where(AIAnalysis.project_id == project_id).order_by(AIAnalysis.created_at.desc()))
    return [AIAnalysisRead.model_validate(row) for row in result.scalars().all()]


@router.post("/projects/{project_id}/ai/generate-tests", status_code=status.HTTP_501_NOT_IMPLEMENTED)
async def generate_tests(project_id: UUID, principal: Principal = Depends(get_current_principal), session: AsyncSession = Depends(get_session)):
    await ensure_project(session, project_id, principal.organization_id)
    raise HTTPException(status_code=status.HTTP_501_NOT_IMPLEMENTED, detail="TODO: connect approved LLM provider and persist generated test cases")


@router.post("/projects/{project_id}/scanner/website", response_model=WebsiteScanRead, status_code=status.HTTP_201_CREATED)
async def scan_website(
    project_id: UUID,
    payload: WebsiteScanCreate,
    principal: Principal = Depends(require_roles("admin", "manager", "qa_engineer", "developer")),
    session: AsyncSession = Depends(get_session),
) -> WebsiteScanRead:
    return await create_website_scan(project_id, payload, principal, session)


@router.get("/projects/{project_id}/website-scans", response_model=list[WebsiteScanRead])
async def list_website_scans(
    project_id: UUID,
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> list[WebsiteScanRead]:
    await ensure_project(session, project_id, principal.organization_id)
    result = await session.execute(
        select(WebsiteScan).where(WebsiteScan.project_id == project_id).order_by(WebsiteScan.created_at.desc())
    )
    return [WebsiteScanRead.model_validate(row) for row in result.scalars().all()]


@router.post("/projects/{project_id}/website-scans", response_model=WebsiteScanRead, status_code=status.HTTP_201_CREATED)
async def create_website_scan(
    project_id: UUID,
    payload: WebsiteScanCreate,
    principal: Principal = Depends(require_roles("admin", "manager", "qa_engineer", "developer")),
    session: AsyncSession = Depends(get_session),
) -> WebsiteScanRead:
    await ensure_project(session, project_id, principal.organization_id)
    try:
        result = await WebsiteScanner().scan(str(payload.url), max_pages=payload.max_pages, max_depth=payload.max_depth)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    scan = WebsiteScan(project_id=project_id, url=str(payload.url), **result)
    session.add(scan)
    await session.commit()
    await session.refresh(scan)
    return WebsiteScanRead.model_validate(scan)


@router.get("/projects/{project_id}/workflow-pipelines", response_model=list[WorkflowPipelineRead])
async def list_workflow_pipelines(
    project_id: UUID,
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> list[WorkflowPipelineRead]:
    await ensure_project(session, project_id, principal.organization_id)
    result = await session.execute(
        select(WorkflowPipeline).where(WorkflowPipeline.project_id == project_id).order_by(WorkflowPipeline.created_at.desc())
    )
    return [WorkflowPipelineRead.model_validate(row) for row in result.scalars().all()]


@router.post("/projects/{project_id}/workflow-pipelines", response_model=WorkflowPipelineRead, status_code=status.HTTP_201_CREATED)
async def create_workflow_pipeline(
    project_id: UUID,
    payload: WorkflowPipelineCreate,
    principal: Principal = Depends(require_roles("admin", "manager", "qa_engineer")),
    session: AsyncSession = Depends(get_session),
) -> WorkflowPipelineRead:
    await ensure_project(session, project_id, principal.organization_id)
    pipeline = WorkflowPipeline(project_id=project_id, **payload.model_dump())
    session.add(pipeline)
    await session.commit()
    await session.refresh(pipeline)
    return WorkflowPipelineRead.model_validate(pipeline)


@router.get("/projects/{project_id}/release-reports", response_model=list[ReleaseReportRead])
async def list_release_reports(
    project_id: UUID,
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> list[ReleaseReportRead]:
    await ensure_project(session, project_id, principal.organization_id)
    result = await session.execute(select(ReleaseReport).where(ReleaseReport.project_id == project_id).order_by(ReleaseReport.created_at.desc()))
    return [ReleaseReportRead.model_validate(row) for row in result.scalars().all()]


@router.post("/projects/{project_id}/release-reports", response_model=ReleaseReportRead, status_code=status.HTTP_201_CREATED)
async def create_release_report(
    project_id: UUID,
    payload: ReleaseReportCreate,
    principal: Principal = Depends(require_roles("admin", "manager", "qa_engineer")),
    session: AsyncSession = Depends(get_session),
) -> ReleaseReportRead:
    await ensure_project(session, project_id, principal.organization_id)
    report = ReleaseReport(project_id=project_id, **payload.model_dump())
    session.add(report)
    await session.commit()
    await session.refresh(report)
    return ReleaseReportRead.model_validate(report)


@router.get("/integrations", response_model=list[IntegrationRead])
async def list_integrations(
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> list[IntegrationRead]:
    result = await session.execute(select(Integration).where(Integration.organization_id == principal.organization_id).order_by(Integration.created_at.desc()))
    return [IntegrationRead.model_validate(row) for row in result.scalars().all()]


@router.post("/integrations", response_model=IntegrationRead, status_code=status.HTTP_201_CREATED)
async def create_integration(
    payload: IntegrationCreate,
    principal: Principal = Depends(require_roles("admin", "manager")),
    session: AsyncSession = Depends(get_session),
) -> IntegrationRead:
    integration = Integration(organization_id=principal.organization_id, **payload.model_dump())
    session.add(integration)
    await session.commit()
    await session.refresh(integration)
    return IntegrationRead.model_validate(integration)
