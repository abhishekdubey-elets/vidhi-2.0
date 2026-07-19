import asyncio
import re
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import RedirectResponse
from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import Principal, get_current_principal, require_roles
from app.auth.security import create_access_token, hash_password, verify_password
from app.db.models import (
    AIAnalysis,
    BugReport,
    Execution,
    Integration,
    Organization,
    OrganizationMember,
    Project,
    ProjectInputSource,
    Repository,
    ReleaseReport,
    TestCase,
    User,
    WebsiteScan,
    WorkflowPipeline,
)
from app.db.session import get_session
from app.models.schemas import (
    AIAnalysisRead,
    AuthResponse,
    BugReportCreate,
    BugReportRead,
    DashboardMetrics,
    ExecutionCreate,
    ExecutionRead,
    IntegrationCreate,
    IntegrationRead,
    GitHubAuthorizationRead,
    GitHubBranchRead,
    GitHubPullRequestRead,
    GitHubRepositoryRead,
    LoginRequest,
    OpenAPIImportRequest,
    OpenAPIImportResult,
    OrganizationRead,
    ProjectCreate,
    ProjectInputSourceCreate,
    ProjectInputSourceRead,
    ProjectRead,
    RepositoryCreate,
    RepositoryAnalysisRequest,
    RepositoryAnalysisResult,
    RepositoryAnalysisSummary,
    RepositoryRead,
    ReleaseReportCreate,
    ReleaseReportRead,
    SignupRequest,
    TestCaseCreate,
    TestCaseRead,
    UserRead,
    WebsiteScanCreate,
    WebsiteScanRead,
    WorkflowPipelineCreate,
    WorkflowPipelineRead,
)
from app.services.openapi_importer import OpenAPIImportError, iter_operations, load_openapi_document, test_cases_for_operation
from app.services.scanner import WebsiteScanner
from app.services.github_oauth import (
    GitHubOAuthError,
    authorization_url as github_authorization_url,
    decrypt_credentials,
    encrypt_credentials,
    exchange_code,
    get_authenticated_user,
    get_file_content,
    get_repository,
    get_repository_tree,
    list_branches as list_github_branches,
    list_open_pull_requests,
    list_recent_commits,
    list_repositories as list_github_repositories,
    parse_oauth_state,
    repository_full_name,
)
from app.core.config import get_settings
from app.services.repository_analyzer import analyze_repository, api_route_from_path, extension, generated_test_cases, is_test_path

router = APIRouter()
SLUG_SEPARATOR_PATTERN = re.compile(r"[^a-z0-9]+")


@router.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


def normalize_email(email: str) -> str:
    return email.strip().lower()


def validate_email(email: str) -> None:
    if "@" not in email or email.startswith("@") or email.endswith("@"):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="A valid email address is required")


def slugify_organization_name(name: str) -> str:
    slug = SLUG_SEPARATOR_PATTERN.sub("-", name.strip().lower()).strip("-")
    return slug or "organization"


async def unique_organization_slug(session: AsyncSession, name: str) -> str:
    base_slug = slugify_organization_name(name)[:240]
    slug = base_slug
    suffix = 2
    while True:
        result = await session.execute(select(Organization.id).where(Organization.slug == slug))
        if result.scalar_one_or_none() is None:
            return slug
        slug = f"{base_slug}-{suffix}"
        suffix += 1


async def ensure_project(session: AsyncSession, project_id: UUID, organization_id: UUID) -> Project:
    result = await session.execute(select(Project).where(Project.id == project_id, Project.organization_id == organization_id))
    project = result.scalar_one_or_none()
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
    return project


async def github_integration(session: AsyncSession, organization_id: UUID) -> Integration:
    result = await session.execute(
        select(Integration).where(
            Integration.organization_id == organization_id,
            Integration.provider == "github",
            Integration.enabled.is_(True),
        )
    )
    integration = result.scalar_one_or_none()
    if integration is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="GitHub is not connected for this organization")
    return integration


def github_repository_read(repository: dict) -> GitHubRepositoryRead:
    try:
        return GitHubRepositoryRead(
            id=int(repository["id"]),
            full_name=str(repository["full_name"]),
            html_url=str(repository["html_url"]),
            clone_url=str(repository["clone_url"]),
            default_branch=str(repository["default_branch"]),
            private=bool(repository["private"]),
        )
    except (KeyError, TypeError, ValueError) as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="GitHub returned an invalid repository") from exc


def github_pull_request_read(repository: Repository, pull_request: dict) -> GitHubPullRequestRead:
    try:
        user = pull_request.get("user") if isinstance(pull_request.get("user"), dict) else {}
        base = pull_request.get("base") if isinstance(pull_request.get("base"), dict) else {}
        head = pull_request.get("head") if isinstance(pull_request.get("head"), dict) else {}
        return GitHubPullRequestRead(
            repository_id=repository.id,
            repository_url=repository.url,
            number=int(pull_request["number"]),
            title=str(pull_request["title"]),
            url=str(pull_request["html_url"]),
            state=str(pull_request.get("state") or "open"),
            draft=bool(pull_request.get("draft")),
            author=str(user["login"]) if user.get("login") else None,
            base_branch=str(base["ref"]) if base.get("ref") else None,
            head_branch=str(head["ref"]) if head.get("ref") else None,
            updated_at=pull_request.get("updated_at"),
            created_at=pull_request.get("created_at"),
        )
    except (KeyError, TypeError, ValueError) as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="GitHub returned an invalid pull request") from exc


def github_callback_redirect(result: str, message: str | None = None) -> RedirectResponse:
    from urllib.parse import urlencode

    base_url = get_settings().frontend_app_url.rstrip("/")
    query = {"github": result}
    if message:
        query["message"] = message[:300]
    return RedirectResponse(f"{base_url}/settings?{urlencode(query)}", status_code=status.HTTP_303_SEE_OTHER)


async def ensure_repository(session: AsyncSession, project_id: UUID, repository_id: UUID) -> Repository:
    result = await session.execute(select(Repository).where(Repository.id == repository_id, Repository.project_id == project_id))
    repository = result.scalar_one_or_none()
    if repository is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Repository not found")
    if repository.provider != "github":
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Repository analysis is only available for GitHub repositories")
    return repository


def analysis_source_paths(tree: list[dict]) -> list[str]:
    candidates: list[str] = []
    for entry in tree:
        path = entry.get("path")
        if entry.get("type") != "blob" or not isinstance(path, str) or extension(path) not in {".py", ".js", ".jsx", ".ts", ".tsx"}:
            continue
        lower = path.lower()
        filename = lower.rsplit("/", 1)[-1]
        if (
            api_route_from_path(path)
            or is_test_path(path)
            or filename in {"app.tsx", "app.jsx", "app.js", "main.tsx", "main.jsx", "main.js", "index.tsx", "index.jsx"}
            or any(token in lower for token in ("api", "route", "router", "controller", "playwright", "cypress"))
        ):
            candidates.append(path)
    return sorted(candidates)[:40]


@router.post("/auth/signup", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
async def signup(payload: SignupRequest, session: AsyncSession = Depends(get_session)) -> AuthResponse:
    email = normalize_email(payload.email)
    validate_email(email)
    organization_name = payload.organization_name.strip()
    display_name = payload.name.strip() if payload.name else None

    existing_user = await session.execute(select(User.id).where(User.email == email))
    if existing_user.scalar_one_or_none() is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account already exists for this email")

    organization = Organization(
        name=organization_name,
        slug=await unique_organization_slug(session, organization_name),
        plan="free",
    )
    user = User(email=email, name=display_name, password_hash=hash_password(payload.password), disabled=False)
    session.add_all([organization, user])
    await session.flush()

    membership = OrganizationMember(organization_id=organization.id, user_id=user.id, role="admin")
    session.add(membership)
    await session.commit()
    await session.refresh(user)
    await session.refresh(organization)

    access_token, expires_at = create_access_token(user.id, organization.id, membership.role)
    return AuthResponse(
        access_token=access_token,
        expires_at=expires_at,
        user=UserRead.model_validate(user),
        organization=OrganizationRead.model_validate(organization),
        role=membership.role,
    )


@router.post("/auth/login", response_model=AuthResponse)
async def login(payload: LoginRequest, session: AsyncSession = Depends(get_session)) -> AuthResponse:
    email = normalize_email(payload.email)
    validate_email(email)

    user_result = await session.execute(select(User).where(User.email == email))
    user = user_result.scalar_one_or_none()
    if user is None or user.disabled or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")

    membership_query = (
        select(OrganizationMember, Organization)
        .join(Organization, Organization.id == OrganizationMember.organization_id)
        .where(OrganizationMember.user_id == user.id)
        .order_by(OrganizationMember.created_at.asc())
    )
    if payload.organization_slug:
        membership_query = membership_query.where(Organization.slug == payload.organization_slug.strip().lower())

    membership_result = await session.execute(membership_query)
    row = membership_result.first()
    if row is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No organization membership found for this account")

    membership, organization = row
    access_token, expires_at = create_access_token(user.id, organization.id, membership.role)
    return AuthResponse(
        access_token=access_token,
        expires_at=expires_at,
        user=UserRead.model_validate(user),
        organization=OrganizationRead.model_validate(organization),
        role=membership.role,
    )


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


@router.get("/projects/{project_id}/repositories", response_model=list[RepositoryRead])
async def list_project_repositories(
    project_id: UUID,
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> list[RepositoryRead]:
    await ensure_project(session, project_id, principal.organization_id)
    result = await session.execute(select(Repository).where(Repository.project_id == project_id).order_by(Repository.created_at.desc()))
    return [RepositoryRead.model_validate(row) for row in result.scalars().all()]


@router.get("/projects/{project_id}/github/pull-requests", response_model=list[GitHubPullRequestRead])
async def list_project_github_pull_requests(
    project_id: UUID,
    repository_id: UUID | None = Query(default=None),
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> list[GitHubPullRequestRead]:
    await ensure_project(session, project_id, principal.organization_id)
    integration = await github_integration(session, principal.organization_id)
    if repository_id is not None:
        repositories = [await ensure_repository(session, project_id, repository_id)]
    else:
        repositories_result = await session.execute(
            select(Repository).where(Repository.project_id == project_id, Repository.provider == "github").order_by(Repository.created_at.desc())
        )
        repositories = repositories_result.scalars().all()
    if not repositories:
        return []
    try:
        credentials = decrypt_credentials(integration.encrypted_credentials)
        pull_request_groups = await asyncio.gather(
            *(list_open_pull_requests(credentials["access_token"], repository_full_name(repository.url)) for repository in repositories)
        )
    except GitHubOAuthError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    pull_requests = [
        github_pull_request_read(repository, pull_request)
        for repository, group in zip(repositories, pull_request_groups, strict=True)
        for pull_request in group
    ]
    return sorted(pull_requests, key=lambda pull_request: pull_request.updated_at or pull_request.created_at, reverse=True)


@router.post("/projects/{project_id}/repositories/github", response_model=RepositoryRead, status_code=status.HTTP_201_CREATED)
async def attach_github_repository(
    project_id: UUID,
    payload: RepositoryCreate,
    principal: Principal = Depends(require_roles("admin", "manager", "qa_engineer", "developer")),
    session: AsyncSession = Depends(get_session),
) -> RepositoryRead:
    if payload.provider.lower() != "github":
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="This endpoint only supports GitHub repositories")
    await ensure_project(session, project_id, principal.organization_id)
    integration = await github_integration(session, principal.organization_id)
    try:
        credentials = decrypt_credentials(integration.encrypted_credentials)
        remote_repository = await get_repository(credentials["access_token"], payload.full_name)
    except GitHubOAuthError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    repository_url = str(remote_repository["clone_url"])
    existing = await session.execute(
        select(Repository).where(Repository.project_id == project_id, Repository.provider == "github", Repository.url == repository_url)
    )
    if existing.scalar_one_or_none() is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This GitHub repository is already attached to the project")

    repository = Repository(
        project_id=project_id,
        provider="github",
        url=repository_url,
        default_branch=str(remote_repository.get("default_branch") or "main"),
    )
    source = ProjectInputSource(
        project_id=project_id,
        source_type="github",
        name=str(remote_repository.get("full_name") or payload.full_name),
        uri=str(remote_repository.get("html_url") or ""),
        status="completed",
        metadata_json={
            "repository_id": remote_repository.get("id"),
            "default_branch": remote_repository.get("default_branch"),
            "private": bool(remote_repository.get("private")),
        },
    )
    session.add_all([repository, source])
    await session.commit()
    await session.refresh(repository)
    return RepositoryRead.model_validate(repository)


@router.delete("/projects/{project_id}/repositories/{repository_id}", status_code=status.HTTP_204_NO_CONTENT)
async def detach_project_repository(
    project_id: UUID,
    repository_id: UUID,
    principal: Principal = Depends(require_roles("admin", "manager", "qa_engineer", "developer")),
    session: AsyncSession = Depends(get_session),
) -> None:
    await ensure_project(session, project_id, principal.organization_id)
    result = await session.execute(select(Repository).where(Repository.id == repository_id, Repository.project_id == project_id))
    repository = result.scalar_one_or_none()
    if repository is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Repository not found")
    await session.delete(repository)
    await session.commit()


@router.get("/projects/{project_id}/repositories/{repository_id}/github/branches", response_model=list[GitHubBranchRead])
async def github_repository_branches(
    project_id: UUID,
    repository_id: UUID,
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> list[GitHubBranchRead]:
    await ensure_project(session, project_id, principal.organization_id)
    repository = await ensure_repository(session, project_id, repository_id)
    integration = await github_integration(session, principal.organization_id)
    try:
        credentials = decrypt_credentials(integration.encrypted_credentials)
        branches = await list_github_branches(credentials["access_token"], repository_full_name(repository.url))
        return [GitHubBranchRead(name=branch["name"], protected=bool(branch.get("protected"))) for branch in branches]
    except GitHubOAuthError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc


@router.get("/projects/{project_id}/repositories/{repository_id}/analysis", response_model=RepositoryAnalysisSummary)
async def latest_repository_analysis(
    project_id: UUID,
    repository_id: UUID,
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> RepositoryAnalysisSummary:
    await ensure_project(session, project_id, principal.organization_id)
    await ensure_repository(session, project_id, repository_id)
    result = await session.execute(
        select(AIAnalysis)
        .where(
            AIAnalysis.project_id == project_id,
            AIAnalysis.kind == "github_repository_analysis",
            AIAnalysis.input_ref == str(repository_id),
        )
        .order_by(AIAnalysis.created_at.desc())
        .limit(1)
    )
    analysis = result.scalar_one_or_none()
    return RepositoryAnalysisSummary(analysis=AIAnalysisRead.model_validate(analysis) if analysis else None)


@router.post(
    "/projects/{project_id}/repositories/{repository_id}/analysis",
    response_model=RepositoryAnalysisResult,
    status_code=status.HTTP_201_CREATED,
)
async def analyze_github_repository(
    project_id: UUID,
    repository_id: UUID,
    payload: RepositoryAnalysisRequest,
    principal: Principal = Depends(require_roles("admin", "manager", "qa_engineer", "developer")),
    session: AsyncSession = Depends(get_session),
) -> RepositoryAnalysisResult:
    await ensure_project(session, project_id, principal.organization_id)
    repository = await ensure_repository(session, project_id, repository_id)
    integration = await github_integration(session, principal.organization_id)
    branch = payload.branch or repository.default_branch
    try:
        credentials = decrypt_credentials(integration.encrypted_credentials)
        access_token = credentials["access_token"]
        full_name = repository_full_name(repository.url)
        tree_result, commits, pull_requests = await asyncio.gather(
            get_repository_tree(access_token, full_name, branch),
            list_recent_commits(access_token, full_name, branch),
            list_open_pull_requests(access_token, full_name),
        )
        tree = [entry for entry in tree_result["tree"] if isinstance(entry, dict)]
        source_contents: dict[str, str] = {}
        content_paths = analysis_source_paths(tree)
        content_results = await asyncio.gather(
            *(get_file_content(access_token, full_name, path, branch) for path in content_paths),
            return_exceptions=True,
        )
        for path, content in zip(content_paths, content_results, strict=True):
            if isinstance(content, str):
                source_contents[path] = content
        output = analyze_repository(
            repository_id=str(repository.id),
            repository_url=repository.url,
            full_name=full_name,
            branch=branch,
            paths=[entry.get("path", "") for entry in tree if isinstance(entry.get("path"), str)],
            contents=source_contents,
            tree_truncated=bool(tree_result.get("truncated")),
            commits=commits,
            pull_requests=pull_requests,
        )
    except GitHubOAuthError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    analysis = AIAnalysis(
        project_id=project_id,
        kind="github_repository_analysis",
        input_ref=str(repository.id),
        output=output,
    )
    session.add(analysis)
    created_test_cases: list[TestCase] = []
    if payload.generate_test_cases:
        existing_result = await session.execute(select(TestCase).where(TestCase.project_id == project_id))
        existing_keys = {
            test_case.source_trace.get("dedupe_key")
            for test_case in existing_result.scalars().all()
            if isinstance(test_case.source_trace, dict) and test_case.source_trace.get("dedupe_key")
        }
        for test_case_payload in generated_test_cases(output):
            if test_case_payload["source_trace"]["dedupe_key"] in existing_keys:
                continue
            test_case = TestCase(project_id=project_id, **test_case_payload)
            session.add(test_case)
            created_test_cases.append(test_case)

    await session.commit()
    await session.refresh(analysis)
    for test_case in created_test_cases:
        await session.refresh(test_case)
    return RepositoryAnalysisResult(
        analysis=AIAnalysisRead.model_validate(analysis),
        created_test_cases=[TestCaseRead.model_validate(test_case) for test_case in created_test_cases],
    )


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


@router.get("/projects/{project_id}/input-sources", response_model=list[ProjectInputSourceRead])
async def list_input_sources(
    project_id: UUID,
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> list[ProjectInputSourceRead]:
    await ensure_project(session, project_id, principal.organization_id)
    result = await session.execute(
        select(ProjectInputSource).where(ProjectInputSource.project_id == project_id).order_by(ProjectInputSource.created_at.desc())
    )
    return [ProjectInputSourceRead.model_validate(row) for row in result.scalars().all()]


@router.post("/projects/{project_id}/input-sources", response_model=ProjectInputSourceRead, status_code=status.HTTP_201_CREATED)
async def create_input_source(
    project_id: UUID,
    payload: ProjectInputSourceCreate,
    principal: Principal = Depends(require_roles("admin", "manager", "qa_engineer", "developer")),
    session: AsyncSession = Depends(get_session),
) -> ProjectInputSourceRead:
    await ensure_project(session, project_id, principal.organization_id)
    source = ProjectInputSource(
        project_id=project_id,
        source_type=payload.source_type,
        name=payload.name,
        uri=payload.uri,
        status=payload.status,
        metadata_json=payload.metadata,
    )
    session.add(source)
    await session.commit()
    await session.refresh(source)
    return ProjectInputSourceRead.model_validate(source)


@router.post("/projects/{project_id}/openapi/import", response_model=OpenAPIImportResult, status_code=status.HTTP_201_CREATED)
async def import_openapi(
    project_id: UUID,
    payload: OpenAPIImportRequest,
    principal: Principal = Depends(require_roles("admin", "manager", "qa_engineer", "developer")),
    session: AsyncSession = Depends(get_session),
) -> OpenAPIImportResult:
    await ensure_project(session, project_id, principal.organization_id)
    source = ProjectInputSource(
        project_id=project_id,
        source_type="openapi",
        name=payload.source_name,
        uri=payload.url,
        status="processing",
        metadata_json={},
    )
    session.add(source)
    await session.flush()

    try:
        document = await load_openapi_document(url=payload.url, content=payload.content)
        operations = iter_operations(document)
        created: list[TestCase] = []
        for operation in operations:
            for case in test_cases_for_operation(operation, payload.default_framework):
                test_case = TestCase(project_id=project_id, **case)
                session.add(test_case)
                created.append(test_case)
        source.status = "completed"
        source.metadata_json = {
            "title": document.get("info", {}).get("title"),
            "version": document.get("info", {}).get("version"),
            "operation_count": len(operations),
            "test_case_count": len(created),
        }
        await session.commit()
        await session.refresh(source)
        for test_case in created:
            await session.refresh(test_case)
        return OpenAPIImportResult(
            input_source=ProjectInputSourceRead.model_validate(source),
            created_test_cases=[TestCaseRead.model_validate(test_case) for test_case in created],
            operation_count=len(operations),
        )
    except (OpenAPIImportError, ValueError) as exc:
        source.status = "failed"
        source.error_message = str(exc)
        await session.commit()
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc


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


@router.get("/integrations/github/authorize", response_model=GitHubAuthorizationRead)
async def authorize_github(
    principal: Principal = Depends(require_roles("admin", "manager")),
) -> GitHubAuthorizationRead:
    try:
        return GitHubAuthorizationRead(authorization_url=github_authorization_url(principal.user.id, principal.organization_id))
    except GitHubOAuthError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc


@router.get("/integrations/github/callback", include_in_schema=False)
async def github_callback(
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
    error_description: str | None = Query(default=None),
    session: AsyncSession = Depends(get_session),
) -> RedirectResponse:
    if error:
        return github_callback_redirect("error", error_description or error)
    if not code or not state:
        return github_callback_redirect("error", "GitHub did not return an authorization code")

    try:
        user_id, organization_id = parse_oauth_state(state)
        membership_result = await session.execute(
            select(OrganizationMember).where(
                OrganizationMember.user_id == user_id,
                OrganizationMember.organization_id == organization_id,
                OrganizationMember.role.in_(("admin", "manager")),
            )
        )
        if membership_result.scalar_one_or_none() is None:
            return github_callback_redirect("error", "You no longer have permission to connect GitHub for this organization")

        token_payload = await exchange_code(code)
        account = await get_authenticated_user(str(token_payload["access_token"]))
        config = {
            "account_id": account.get("id"),
            "account_login": account.get("login"),
            "avatar_url": account.get("avatar_url"),
            "scopes": [scope.strip() for scope in str(token_payload.get("scope") or "").split(",") if scope.strip()],
        }
        credentials = encrypt_credentials(
            {
                "access_token": token_payload["access_token"],
                "token_type": token_payload.get("token_type"),
                "scope": token_payload.get("scope"),
            }
        )
        existing_result = await session.execute(
            select(Integration).where(Integration.organization_id == organization_id, Integration.provider == "github")
        )
        integration = existing_result.scalar_one_or_none()
        if integration is None:
            integration = Integration(
                organization_id=organization_id,
                provider="github",
                config=config,
                encrypted_credentials=credentials,
                enabled=True,
            )
            session.add(integration)
        else:
            integration.config = config
            integration.encrypted_credentials = credentials
            integration.enabled = True
        await session.commit()
    except GitHubOAuthError as exc:
        await session.rollback()
        return github_callback_redirect("error", str(exc))
    except Exception:
        await session.rollback()
        return github_callback_redirect("error", "GitHub could not be connected. Please try again.")
    return github_callback_redirect("connected")


@router.get("/integrations/github/repositories", response_model=list[GitHubRepositoryRead])
async def github_repositories(
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> list[GitHubRepositoryRead]:
    integration = await github_integration(session, principal.organization_id)
    try:
        credentials = decrypt_credentials(integration.encrypted_credentials)
        repositories = await list_github_repositories(credentials["access_token"])
        return [github_repository_read(repository) for repository in repositories]
    except GitHubOAuthError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc


@router.post("/integrations", response_model=IntegrationRead, status_code=status.HTTP_201_CREATED)
async def create_integration(
    payload: IntegrationCreate,
    principal: Principal = Depends(require_roles("admin", "manager")),
    session: AsyncSession = Depends(get_session),
) -> IntegrationRead:
    if payload.provider.lower() == "github":
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Use the GitHub OAuth connection flow")
    integration = Integration(organization_id=principal.organization_id, **payload.model_dump())
    session.add(integration)
    await session.commit()
    await session.refresh(integration)
    return IntegrationRead.model_validate(integration)
