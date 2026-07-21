import asyncio
import json
import re
from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import RedirectResponse
from sqlalchemy import case, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import Principal, get_current_principal, require_roles
from app.auth.security import create_access_token, hash_password, verify_password
from app.db.models import (
    ExecutionArtifact,
    ExecutionLog,
    ExecutionPlan,
    ExecutionStep,
    QualityScore,
    SandboxSession,
    AIAnalysis,
    BugReport,
    Execution,
    GitHubAppInstallationAttempt,
    Integration,
    Organization,
    OrganizationMember,
    Project,
    ProjectInputSource,
    Repository,
    ReleaseReport,
    Screenshot,
    TestCase,
    User,
    WebhookDelivery,
    WorkflowPipeline,
)
from app.db.session import get_session
from app.models.schemas import (
    AIAnalysisRead,
    AITestGenerationRequest,
    AITestGenerationResult,
    AuthResponse,
    BugReportCreate,
    BugReportRead,
    DashboardMetrics,
    ExecutionArtifactRead,
    ExecutionCreate,
    ExecutionLogPage,
    ExecutionLogRead,
    ExecutionPlanDetailRead,
    QualityScoreRead,
    ExecutionPlanPage,
    ExecutionPlanRead,
    ExecutionRead,
    ExecutionStepRead,
    ExecutionTimelineRead,
    GitHubAppInstallationUrlRead,
    GitHubAppStatusRead,
    GitHubAuthorizationRead,
    GitHubBranchRead,
    GitHubPullRequestRead,
    GitHubRepositoryRead,
    GitLabAuthorizationRead,
    IntegrationCreate,
    IntegrationRead,
    LoginRequest,
    OpenAPIImportRequest,
    OpenAPIImportResult,
    OrganizationRead,
    ProjectCreate,
    ProjectInputSourceCreate,
    ProjectInputSourceRead,
    ProjectRead,
    ReleaseReportCreate,
    ReleaseReportRead,
    RepositoryAnalysisRequest,
    RepositoryAnalysisResult,
    RepositoryAnalysisSummary,
    RepositoryCreate,
    RepositoryRead,
    RepositoryWebhookRead,
    DiagnosticsReportRead,
    QueueMetricsRead,
    WebhookRedeliverRequest,
    WebhookSyncRequest,
    WorkersSummaryRead,
    SandboxSessionRead,
    ScreenshotRead,
    SignupRequest,
    TestCaseCreate,
    TestCaseRead,
    TimelineEntryRead,
    UserRead,
    WorkflowPipelineCreate,
    WorkflowPipelineRead,
)
from app.services.openapi_importer import OpenAPIImportError, iter_operations, load_openapi_document, test_cases_for_operation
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
from app.services import diagnostics, webhook_manager, worker_registry
from app.services.execution_timeline import build_timeline, summarise_timeline
from app.services.github_app import (
    GITHUB_APP_INSTALL_COOKIE,
    GitHubAppError,
    app_installation_page_url,
    get_installation as get_github_app_installation,
    github_app_is_configured,
    installation_access_token,
    installation_redirect_url,
    list_installation_repositories,
    parse_installation_state,
    verify_webhook_signature,
)
from app.services.gitlab_oauth import (
    GitLabOAuthError,
    authorization_url as gitlab_authorization_url,
    create_project_hook,
    create_webhook_secret as create_gitlab_webhook_secret,
    exchange_code as exchange_gitlab_code,
    get_authenticated_user as get_gitlab_authenticated_user,
    get_repository as get_gitlab_repository,
    list_repositories as list_gitlab_repositories,
    parse_oauth_state as parse_gitlab_oauth_state,
    verify_webhook_token as verify_gitlab_webhook_token,
)
from app.core.config import get_settings
from app.services.repository_analyzer import analyze_repository, api_route_from_path, extension, generated_test_cases, is_test_path
from app.services.ai_generator import AIGenerationError, generate_test_cases as ai_generate_test_cases, normalized_categories
from app.services.webhook_queue import enqueue_webhook_delivery

router = APIRouter()
SLUG_SEPARATOR_PATTERN = re.compile(r"[^a-z0-9]+")


@router.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/system/workers", response_model=WorkersSummaryRead)
async def system_workers(
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> WorkersSummaryRead:
    """Liveness and telemetry for every worker process, from their heartbeats."""
    return WorkersSummaryRead(**await worker_registry.workers_summary(session))


@router.get("/system/queue", response_model=QueueMetricsRead)
async def system_queue(
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> QueueMetricsRead:
    """Queue depth and outcomes for this organization's webhook deliveries."""
    return QueueMetricsRead(**await worker_registry.queue_metrics(session, principal.organization_id))


@router.get("/system/diagnostics", response_model=DiagnosticsReportRead)
async def system_diagnostics(
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> DiagnosticsReportRead:
    """One health report across every subsystem the pipeline depends on."""
    return DiagnosticsReportRead(**await diagnostics.run_diagnostics(session, principal.organization_id))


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
        select(Integration)
        .where(
            Integration.organization_id == organization_id,
            Integration.provider.in_(("github_app", "github")),
            Integration.enabled.is_(True),
        )
        .order_by(case((Integration.provider == "github_app", 0), else_=1))
    )
    integration = result.scalars().first()
    if integration is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="GitHub is not connected for this organization")
    return integration


async def github_access_token(integration: Integration) -> str:
    if integration.provider == "github":
        return str(decrypt_credentials(integration.encrypted_credentials)["access_token"])
    installation_id = integration.config.get("installation_id") if isinstance(integration.config, dict) else None
    if integration.provider != "github_app" or not isinstance(installation_id, str) or not installation_id:
        raise GitHubAppError("GitHub App installation credentials are invalid")
    return await installation_access_token(installation_id)


async def gitlab_integration(session: AsyncSession, organization_id: UUID) -> Integration:
    result = await session.execute(
        select(Integration).where(
            Integration.organization_id == organization_id,
            Integration.provider == "gitlab",
            Integration.enabled.is_(True),
        )
    )
    integration = result.scalar_one_or_none()
    if integration is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="GitLab is not connected for this organization")
    return integration


def gitlab_repository_read(repository: dict) -> GitHubRepositoryRead:
    try:
        visibility = str(repository.get("visibility") or "")
        return GitHubRepositoryRead(
            id=int(repository["id"]),
            full_name=str(repository["path_with_namespace"]),
            html_url=str(repository["web_url"]),
            clone_url=str(repository["http_url_to_repo"]),
            default_branch=str(repository.get("default_branch") or "main"),
            private=visibility == "private",
        )
    except (KeyError, TypeError, ValueError) as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="GitLab returned an invalid project") from exc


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


def pull_request_sort_key(pull_request: GitHubPullRequestRead) -> float:
    """
    Recency key for ordering pull requests, newest first.

    Returns an epoch float rather than the datetime itself so the comparison can
    never raise: both timestamps are optional, and a PR carrying neither would
    otherwise put `None` in the sort key and take down the whole listing with a
    TypeError. Naive values are treated as UTC, because mixing naive and aware
    datetimes raises the same way.

    Undated pull requests sort oldest, so they land last under `reverse=True`.
    """
    stamp = pull_request.updated_at or pull_request.created_at
    if stamp is None:
        return float("-inf")
    if stamp.tzinfo is None:
        stamp = stamp.replace(tzinfo=timezone.utc)
    return stamp.timestamp()


def github_callback_redirect(result: str, message: str | None = None) -> RedirectResponse:
    return integration_callback_redirect("github", result, message)


def integration_callback_redirect(provider: str, result: str, message: str | None = None) -> RedirectResponse:
    from urllib.parse import urlencode

    base_url = get_settings().frontend_app_url.rstrip("/")
    query = {provider: result}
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
        access_token = await github_access_token(integration)
        pull_request_groups = await asyncio.gather(
            *(list_open_pull_requests(access_token, repository_full_name(repository.url)) for repository in repositories)
        )
    except (GitHubOAuthError, GitHubAppError) as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    pull_requests = [
        github_pull_request_read(repository, pull_request)
        for repository, group in zip(repositories, pull_request_groups, strict=True)
        for pull_request in group
    ]
    return sorted(pull_requests, key=pull_request_sort_key, reverse=True)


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
        access_token = await github_access_token(integration)
        remote_repository = await get_repository(access_token, payload.full_name)
    except (GitHubOAuthError, GitHubAppError) as exc:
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

    # Provision the webhook automatically. Best-effort: a failure here (missing
    # scope, no callback URL configured) is recorded on the repository and shown
    # on the webhook status page — it must never fail the connect itself.
    try:
        await webhook_manager.ensure_webhook(session, repository, access_token)
    except Exception:  # noqa: BLE001 — provisioning is strictly best-effort
        await session.rollback()

    return RepositoryRead.model_validate(repository)


@router.post("/projects/{project_id}/repositories/gitlab", response_model=RepositoryRead, status_code=status.HTTP_201_CREATED)
async def attach_gitlab_repository(
    project_id: UUID,
    payload: RepositoryCreate,
    principal: Principal = Depends(require_roles("admin", "manager", "qa_engineer", "developer")),
    session: AsyncSession = Depends(get_session),
) -> RepositoryRead:
    if payload.provider.lower() != "gitlab":
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="This endpoint only supports GitLab repositories")
    await ensure_project(session, project_id, principal.organization_id)
    integration = await gitlab_integration(session, principal.organization_id)
    try:
        credentials = decrypt_credentials(integration.encrypted_credentials)
        access_token = str(credentials["access_token"])
        webhook_secret = credentials.get("webhook_secret")
        if not isinstance(webhook_secret, str) or not webhook_secret:
            raise GitLabOAuthError("GitLab webhook credentials are invalid")
        remote_repository = await get_gitlab_repository(access_token, payload.full_name)
    except (GitHubOAuthError, GitLabOAuthError) as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    repository_url = str(remote_repository["http_url_to_repo"])
    existing = await session.execute(
        select(Repository).where(Repository.project_id == project_id, Repository.provider == "gitlab", Repository.url == repository_url)
    )
    if existing.scalar_one_or_none() is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This GitLab repository is already attached to the project")
    webhook_url = get_settings().gitlab_webhook_url
    if not webhook_url:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="GitLab webhook URL is not configured on this server")
    try:
        hook = await create_project_hook(access_token, int(remote_repository["id"]), webhook_url, webhook_secret)
    except GitLabOAuthError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    repository = Repository(
        project_id=project_id,
        provider="gitlab",
        url=repository_url,
        default_branch=str(remote_repository.get("default_branch") or "main"),
    )
    source = ProjectInputSource(
        project_id=project_id,
        source_type="gitlab",
        name=str(remote_repository.get("path_with_namespace") or payload.full_name),
        uri=str(remote_repository.get("web_url") or ""),
        status="completed",
        metadata_json={"repository_id": remote_repository.get("id"), "default_branch": remote_repository.get("default_branch"), "webhook_id": hook.get("id")},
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

    # Remove the managed webhook first. Best-effort: an orphaned hook is a far
    # smaller problem than a repository that cannot be disconnected.
    if repository.provider == "github":
        try:
            integration = await github_integration(session, principal.organization_id)
            await webhook_manager.delete_webhook(repository, await github_access_token(integration))
        except Exception:  # noqa: BLE001
            pass

    await session.delete(repository)
    await session.commit()


async def _repository_github_token(session: AsyncSession, organization_id: UUID) -> str:
    integration = await github_integration(session, organization_id)
    return await github_access_token(integration)


@router.get(
    "/projects/{project_id}/repositories/{repository_id}/webhook",
    response_model=RepositoryWebhookRead,
)
async def get_repository_webhook(
    project_id: UUID,
    repository_id: UUID,
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> RepositoryWebhookRead:
    """Live health of the repository's managed webhook, read from the provider."""
    await ensure_project(session, project_id, principal.organization_id)
    repository = await ensure_repository(session, project_id, repository_id)
    try:
        token = await _repository_github_token(session, principal.organization_id)
    except (GitHubOAuthError, GitHubAppError) as exc:
        return RepositoryWebhookRead(
            provider=repository.provider,
            configured=False,
            callback_url=webhook_manager.callback_url(repository.provider),
            status="error",
            message=str(exc),
        )
    status_result = await webhook_manager.webhook_status(repository, token)
    return RepositoryWebhookRead(**status_result.to_dict())


@router.post(
    "/projects/{project_id}/repositories/{repository_id}/webhook/sync",
    response_model=RepositoryWebhookRead,
)
async def sync_repository_webhook(
    project_id: UUID,
    repository_id: UUID,
    payload: WebhookSyncRequest | None = None,
    principal: Principal = Depends(require_roles("admin", "manager", "qa_engineer", "developer")),
    session: AsyncSession = Depends(get_session),
) -> RepositoryWebhookRead:
    """
    Re-provision the webhook — create it if missing, or fix a drifted URL/events.

    An optional `events` list chooses which triggers fire the pipeline (push
    and/or pull_request); omitting it preserves the current subscription.
    """
    await ensure_project(session, project_id, principal.organization_id)
    repository = await ensure_repository(session, project_id, repository_id)
    try:
        token = await _repository_github_token(session, principal.organization_id)
    except (GitHubOAuthError, GitHubAppError) as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    await webhook_manager.ensure_webhook(session, repository, token, payload.triggers if payload else None)
    status_result = await webhook_manager.webhook_status(repository, token)
    return RepositoryWebhookRead(**status_result.to_dict())


@router.post(
    "/projects/{project_id}/repositories/{repository_id}/webhook/test",
    status_code=status.HTTP_202_ACCEPTED,
)
async def test_repository_webhook(
    project_id: UUID,
    repository_id: UUID,
    principal: Principal = Depends(require_roles("admin", "manager", "qa_engineer", "developer")),
    session: AsyncSession = Depends(get_session),
) -> dict:
    """Send a provider test ping to the managed webhook."""
    await ensure_project(session, project_id, principal.organization_id)
    repository = await ensure_repository(session, project_id, repository_id)
    try:
        token = await _repository_github_token(session, principal.organization_id)
        await webhook_manager.test_webhook(repository, token)
    except (GitHubOAuthError, GitHubAppError) as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    return {"accepted": True}


@router.post(
    "/projects/{project_id}/repositories/{repository_id}/webhook/redeliver",
    status_code=status.HTTP_202_ACCEPTED,
)
async def redeliver_repository_webhook(
    project_id: UUID,
    repository_id: UUID,
    payload: WebhookRedeliverRequest | None = None,
    principal: Principal = Depends(require_roles("admin", "manager", "qa_engineer", "developer")),
    session: AsyncSession = Depends(get_session),
) -> dict:
    """Redeliver a past webhook delivery (the most recent one by default)."""
    await ensure_project(session, project_id, principal.organization_id)
    repository = await ensure_repository(session, project_id, repository_id)
    try:
        token = await _repository_github_token(session, principal.organization_id)
        delivery_id = await webhook_manager.redeliver_last(
            repository, token, payload.delivery_id if payload else None
        )
    except (GitHubOAuthError, GitHubAppError) as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    return {"accepted": True, "delivery_id": delivery_id}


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
        branches = await list_github_branches(await github_access_token(integration), repository_full_name(repository.url))
        return [GitHubBranchRead(name=branch["name"], protected=bool(branch.get("protected"))) for branch in branches]
    except (GitHubOAuthError, GitHubAppError) as exc:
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
        access_token = await github_access_token(integration)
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
    except (GitHubOAuthError, GitHubAppError) as exc:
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


@router.get("/projects/{project_id}/screenshots", response_model=list[ScreenshotRead])
async def list_project_screenshots(
    project_id: UUID,
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> list[ScreenshotRead]:
    await ensure_project(session, project_id, principal.organization_id)
    result = await session.execute(
        select(Screenshot)
        .join(Execution, Execution.id == Screenshot.execution_id)
        .where(Execution.project_id == project_id)
        .order_by(Screenshot.created_at.desc())
    )
    return [ScreenshotRead.model_validate(row) for row in result.scalars().all()]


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


@router.post("/projects/{project_id}/ai/generate-tests", response_model=AITestGenerationResult, status_code=status.HTTP_201_CREATED)
async def generate_tests(
    project_id: UUID,
    payload: AITestGenerationRequest,
    principal: Principal = Depends(require_roles("admin", "manager", "qa_engineer", "developer")),
    session: AsyncSession = Depends(get_session),
) -> AITestGenerationResult:
    await ensure_project(session, project_id, principal.organization_id)
    categories = normalized_categories(payload.categories)
    source = ProjectInputSource(
        project_id=project_id,
        source_type="natural_language",
        name=payload.source_name.strip(),
        status="processing",
        metadata_json={"framework": payload.framework.strip(), "categories": categories},
    )
    session.add(source)
    await session.flush()
    try:
        summary, test_case_payloads = await ai_generate_test_cases(payload.context, payload.framework.strip(), categories)
    except AIGenerationError as exc:
        source.status = "failed"
        source.error_message = str(exc)
        await session.commit()
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc

    test_cases = []
    for test_case_payload in test_case_payloads:
        test_case_payload["source_trace"]["input_source_id"] = str(source.id)
        test_case = TestCase(project_id=project_id, **test_case_payload)
        session.add(test_case)
        test_cases.append(test_case)
    source.status = "completed"
    source.metadata_json = {**source.metadata_json, "test_case_count": len(test_cases)}
    analysis = AIAnalysis(
        project_id=project_id,
        kind="ai_test_generation",
        input_ref=str(source.id),
        output={"summary": summary, "categories": categories, "framework": payload.framework.strip(), "test_case_count": len(test_cases)},
    )
    session.add(analysis)
    await session.commit()
    await session.refresh(source)
    await session.refresh(analysis)
    for test_case in test_cases:
        await session.refresh(test_case)
    return AITestGenerationResult(
        input_source=ProjectInputSourceRead.model_validate(source),
        analysis=AIAnalysisRead.model_validate(analysis),
        created_test_cases=[TestCaseRead.model_validate(test_case) for test_case in test_cases],
    )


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


@router.get("/integrations/gitlab/authorize", response_model=GitLabAuthorizationRead)
async def authorize_gitlab(
    principal: Principal = Depends(require_roles("admin", "manager")),
) -> GitLabAuthorizationRead:
    try:
        return GitLabAuthorizationRead(authorization_url=gitlab_authorization_url(principal.user.id, principal.organization_id))
    except GitLabOAuthError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc


@router.get("/integrations/gitlab/callback", include_in_schema=False)
async def gitlab_callback(
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
    error_description: str | None = Query(default=None),
    session: AsyncSession = Depends(get_session),
) -> RedirectResponse:
    if error:
        return integration_callback_redirect("gitlab", "error", error_description or error)
    if not code or not state:
        return integration_callback_redirect("gitlab", "error", "GitLab did not return an authorization code")
    try:
        user_id, organization_id = parse_gitlab_oauth_state(state)
        membership_result = await session.execute(
            select(OrganizationMember).where(
                OrganizationMember.user_id == user_id,
                OrganizationMember.organization_id == organization_id,
                OrganizationMember.role.in_(("admin", "manager")),
            )
        )
        if membership_result.scalar_one_or_none() is None:
            return integration_callback_redirect("gitlab", "error", "You no longer have permission to connect GitLab")
        token_payload = await exchange_gitlab_code(code)
        account = await get_gitlab_authenticated_user(str(token_payload["access_token"]))
        credentials = encrypt_credentials(
            {
                "access_token": token_payload["access_token"],
                "token_type": token_payload.get("token_type"),
                "refresh_token": token_payload.get("refresh_token"),
                "webhook_secret": create_gitlab_webhook_secret(),
            }
        )
        config = {"account_id": account.get("id"), "account_login": account.get("username"), "avatar_url": account.get("avatar_url")}
        integration_result = await session.execute(
            select(Integration).where(Integration.organization_id == organization_id, Integration.provider == "gitlab")
        )
        integration = integration_result.scalar_one_or_none()
        if integration is None:
            session.add(Integration(organization_id=organization_id, provider="gitlab", config=config, encrypted_credentials=credentials, enabled=True))
        else:
            integration.config = config
            integration.encrypted_credentials = credentials
            integration.enabled = True
        await session.commit()
    except (GitLabOAuthError, GitHubOAuthError) as exc:
        await session.rollback()
        return integration_callback_redirect("gitlab", "error", str(exc))
    except Exception:
        await session.rollback()
        return integration_callback_redirect("gitlab", "error", "GitLab could not be connected. Please try again.")
    return integration_callback_redirect("gitlab", "connected")


@router.get("/integrations/gitlab/repositories", response_model=list[GitHubRepositoryRead])
async def gitlab_repositories(
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> list[GitHubRepositoryRead]:
    integration = await gitlab_integration(session, principal.organization_id)
    try:
        credentials = decrypt_credentials(integration.encrypted_credentials)
        repositories = await list_gitlab_repositories(str(credentials["access_token"]))
        return [gitlab_repository_read(repository) for repository in repositories]
    except (GitLabOAuthError, GitHubOAuthError) as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc


@router.post("/webhooks/gitlab", status_code=status.HTTP_202_ACCEPTED)
async def receive_gitlab_webhook(
    request: Request,
    session: AsyncSession = Depends(get_session),
) -> dict[str, bool]:
    raw_payload = await request.body()
    if len(raw_payload) > 1_000_000:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Webhook payload is too large")
    try:
        payload = json.loads(raw_payload.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="GitLab webhook payload is invalid") from exc
    if not isinstance(payload, dict):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="GitLab webhook payload must be an object")
    received_token = request.headers.get("x-gitlab-token")
    integrations_result = await session.execute(select(Integration).where(Integration.provider == "gitlab", Integration.enabled.is_(True)))
    integration: Integration | None = None
    for candidate in integrations_result.scalars().all():
        try:
            webhook_secret = decrypt_credentials(candidate.encrypted_credentials).get("webhook_secret")
        except GitHubOAuthError:
            continue
        if verify_gitlab_webhook_token(webhook_secret if isinstance(webhook_secret, str) else None, received_token):
            integration = candidate
            break
    if integration is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="GitLab webhook token is invalid")
    event_type = request.headers.get("x-gitlab-event") or "unknown"
    delivery_id = request.headers.get("x-gitlab-event-uuid")
    if not delivery_id:
        import hashlib

        delivery_id = hashlib.sha256(raw_payload).hexdigest()
    project_data = payload.get("project") if isinstance(payload.get("project"), dict) else {}
    clone_url = project_data.get("git_http_url")
    repository: Repository | None = None
    project: Project | None = None
    if isinstance(clone_url, str):
        repository_result = await session.execute(
            select(Repository, Project)
            .join(Project, Project.id == Repository.project_id)
            .where(Repository.provider == "gitlab", Repository.url == clone_url, Project.organization_id == integration.organization_id)
        )
        row = repository_result.first()
        if row:
            repository, project = row
    delivery = WebhookDelivery(
        organization_id=integration.organization_id,
        integration_id=integration.id,
        project_id=project.id if project else None,
        repository_id=repository.id if repository else None,
        provider="gitlab",
        delivery_id=delivery_id,
        event_type=event_type,
        action=str(payload.get("object_attributes", {}).get("action")) if isinstance(payload.get("object_attributes"), dict) and payload.get("object_attributes", {}).get("action") is not None else None,
        status="received",
        payload=payload,
    )
    session.add(delivery)
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        return {"accepted": True, "duplicate": True}
    try:
        if await enqueue_webhook_delivery(delivery.id):
            delivery.status = "queued"
            await session.commit()
    except Exception:
        await session.rollback()
    return {"accepted": True, "duplicate": False}


@router.get("/integrations/github-app/status", response_model=GitHubAppStatusRead)
async def github_app_status(
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> GitHubAppStatusRead:
    integration_result = await session.execute(
        select(Integration).where(
            Integration.organization_id == principal.organization_id,
            Integration.provider == "github_app",
            Integration.enabled.is_(True),
        )
    )
    integration = integration_result.scalar_one_or_none()
    event_count_result = await session.execute(
        select(func.count(WebhookDelivery.id)).where(
            WebhookDelivery.organization_id == principal.organization_id,
            WebhookDelivery.provider == "github",
        )
    )
    latest_event_result = await session.execute(
        select(WebhookDelivery)
        .where(
            WebhookDelivery.organization_id == principal.organization_id,
            WebhookDelivery.provider == "github",
        )
        .order_by(WebhookDelivery.created_at.desc())
        .limit(1)
    )
    latest_event = latest_event_result.scalar_one_or_none()
    config = integration.config if integration and isinstance(integration.config, dict) else {}
    return GitHubAppStatusRead(
        configured=github_app_is_configured(),
        installed=integration is not None,
        installation_id=str(config["installation_id"]) if config.get("installation_id") else None,
        account_login=str(config["account_login"]) if config.get("account_login") else None,
        account_type=str(config["account_type"]) if config.get("account_type") else None,
        webhook_events_received=int(event_count_result.scalar_one() or 0),
        latest_webhook_event=latest_event.event_type if latest_event else None,
        latest_webhook_at=latest_event.created_at if latest_event else None,
    )


@router.post("/integrations/github-app/installation-url", response_model=GitHubAppInstallationUrlRead)
async def create_github_app_installation_url(
    principal: Principal = Depends(require_roles("admin", "manager")),
    session: AsyncSession = Depends(get_session),
) -> GitHubAppInstallationUrlRead:
    if not github_app_is_configured():
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="GitHub App is not configured on this server")
    attempt = GitHubAppInstallationAttempt(
        organization_id=principal.organization_id,
        user_id=principal.user.id,
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=10),
    )
    session.add(attempt)
    await session.commit()
    await session.refresh(attempt)
    try:
        return GitHubAppInstallationUrlRead(installation_url=installation_redirect_url(attempt.id))
    except GitHubAppError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc


@router.get("/integrations/github-app/install", include_in_schema=False)
async def github_app_install(
    state: str | None = Query(default=None),
    session: AsyncSession = Depends(get_session),
) -> RedirectResponse:
    if not state:
        return github_callback_redirect("error", "GitHub App installation request is missing")
    try:
        attempt_id = parse_installation_state(state)
        attempt_result = await session.execute(select(GitHubAppInstallationAttempt).where(GitHubAppInstallationAttempt.id == attempt_id))
        attempt = attempt_result.scalar_one_or_none()
        if attempt is None or attempt.completed_at is not None or attempt.expires_at <= datetime.now(timezone.utc):
            return github_callback_redirect("error", "GitHub App installation request is invalid or expired")
        response = RedirectResponse(app_installation_page_url(), status_code=status.HTTP_303_SEE_OTHER)
        response.set_cookie(
            GITHUB_APP_INSTALL_COOKIE,
            state,
            max_age=600,
            httponly=True,
            secure=get_settings().environment == "production",
            samesite="lax",
            path="/",
        )
        return response
    except GitHubAppError as exc:
        return github_callback_redirect("error", str(exc))


@router.get("/integrations/github-app/setup", include_in_schema=False)
async def github_app_setup(
    request: Request,
    installation_id: str | None = Query(default=None),
    setup_action: str | None = Query(default=None),
    session: AsyncSession = Depends(get_session),
) -> RedirectResponse:
    state = request.cookies.get(GITHUB_APP_INSTALL_COOKIE)
    if not state or not installation_id or setup_action not in {"install", "update"}:
        return github_callback_redirect("error", "GitHub App setup could not be verified")
    try:
        attempt_id = parse_installation_state(state)
        attempt_result = await session.execute(select(GitHubAppInstallationAttempt).where(GitHubAppInstallationAttempt.id == attempt_id))
        attempt = attempt_result.scalar_one_or_none()
        if attempt is None or attempt.completed_at is not None or attempt.expires_at <= datetime.now(timezone.utc):
            return github_callback_redirect("error", "GitHub App installation request is invalid or expired")
        membership_result = await session.execute(
            select(OrganizationMember).where(
                OrganizationMember.user_id == attempt.user_id,
                OrganizationMember.organization_id == attempt.organization_id,
                OrganizationMember.role.in_(("admin", "manager")),
            )
        )
        if membership_result.scalar_one_or_none() is None:
            return github_callback_redirect("error", "You no longer have permission to install GitHub App")
        installation = await get_github_app_installation(installation_id)
        account = installation.get("account") if isinstance(installation.get("account"), dict) else {}
        config = {
            "installation_id": str(installation["id"]),
            "account_id": account.get("id"),
            "account_login": account.get("login"),
            "account_type": account.get("type"),
            "repository_selection": installation.get("repository_selection"),
            "app_slug": get_settings().github_app_slug,
        }
        integration_result = await session.execute(
            select(Integration).where(
                Integration.organization_id == attempt.organization_id,
                Integration.provider == "github_app",
            )
        )
        integration = integration_result.scalar_one_or_none()
        if integration is None:
            session.add(Integration(organization_id=attempt.organization_id, provider="github_app", config=config, enabled=True))
        else:
            integration.config = config
            integration.enabled = True
        attempt.completed_at = datetime.now(timezone.utc)
        await session.commit()
    except GitHubAppError as exc:
        await session.rollback()
        return github_callback_redirect("error", str(exc))
    except Exception:
        await session.rollback()
        return github_callback_redirect("error", "GitHub App could not be connected. Please try again.")
    response = github_callback_redirect("app-connected")
    response.delete_cookie(GITHUB_APP_INSTALL_COOKIE, path="/")
    return response


@router.post("/webhooks/github", status_code=status.HTTP_202_ACCEPTED)
async def receive_github_webhook(
    request: Request,
    session: AsyncSession = Depends(get_session),
) -> dict[str, bool]:
    raw_payload = await request.body()
    if len(raw_payload) > 1_000_000:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Webhook payload is too large")
    if not verify_webhook_signature(raw_payload, request.headers.get("x-hub-signature-256")):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="GitHub webhook signature is invalid")
    delivery_id = request.headers.get("x-github-delivery")
    event_type = request.headers.get("x-github-event")
    if not delivery_id or not event_type:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="GitHub webhook headers are incomplete")
    try:
        payload = json.loads(raw_payload.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="GitHub webhook payload is invalid") from exc
    if not isinstance(payload, dict):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="GitHub webhook payload must be an object")
    installation = payload.get("installation") if isinstance(payload.get("installation"), dict) else {}
    installation_id = str(installation["id"]) if installation.get("id") is not None else None
    integration: Integration | None = None
    if installation_id:
        integrations_result = await session.execute(
            select(Integration).where(Integration.provider == "github_app", Integration.enabled.is_(True))
        )
        integration = next(
            (
                candidate
                for candidate in integrations_result.scalars().all()
                if isinstance(candidate.config, dict) and str(candidate.config.get("installation_id")) == installation_id
            ),
            None,
        )
    repository_data = payload.get("repository") if isinstance(payload.get("repository"), dict) else {}
    clone_url = repository_data.get("clone_url")
    repository: Repository | None = None
    project: Project | None = None
    if integration and isinstance(clone_url, str):
        repository_result = await session.execute(
            select(Repository, Project)
            .join(Project, Project.id == Repository.project_id)
            .where(Repository.provider == "github", Repository.url == clone_url, Project.organization_id == integration.organization_id)
        )
        row = repository_result.first()
        if row:
            repository, project = row
    delivery = WebhookDelivery(
        organization_id=integration.organization_id if integration else None,
        integration_id=integration.id if integration else None,
        project_id=project.id if project else None,
        repository_id=repository.id if repository else None,
        provider="github",
        delivery_id=delivery_id,
        event_type=event_type,
        action=str(payload["action"]) if payload.get("action") is not None else None,
        installation_id=installation_id,
        status="received",
        payload=payload,
    )
    session.add(delivery)
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        return {"accepted": True, "duplicate": True}
    try:
        if await enqueue_webhook_delivery(delivery.id):
            delivery.status = "queued"
            await session.commit()
    except Exception:
        await session.rollback()
    return {"accepted": True, "duplicate": False}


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
        if integration.provider == "github_app":
            installation_id = integration.config.get("installation_id") if isinstance(integration.config, dict) else None
            if not isinstance(installation_id, str) or not installation_id:
                raise GitHubAppError("GitHub App installation credentials are invalid")
            repositories = await list_installation_repositories(installation_id)
        else:
            repositories = await list_github_repositories(await github_access_token(integration))
        return [github_repository_read(repository) for repository in repositories]
    except (GitHubOAuthError, GitHubAppError) as exc:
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


# ---------------------------------------------------------------------------
# Execution pipeline reads
# ---------------------------------------------------------------------------


async def ensure_execution_plan(session: AsyncSession, project_id: UUID, plan_id: UUID) -> ExecutionPlan:
    """Scope a plan to its project, which `ensure_project` has already scoped to the org."""
    result = await session.execute(
        select(ExecutionPlan).where(ExecutionPlan.id == plan_id, ExecutionPlan.project_id == project_id)
    )
    plan = result.scalar_one_or_none()
    if plan is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Execution plan not found")
    return plan


@router.get("/projects/{project_id}/execution-plans", response_model=ExecutionPlanPage)
async def list_execution_plans(
    project_id: UUID,
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    plan_status: str | None = Query(default=None, alias="status"),
    trigger: str | None = Query(default=None),
    branch: str | None = Query(default=None),
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> ExecutionPlanPage:
    await ensure_project(session, project_id, principal.organization_id)

    filters = [ExecutionPlan.project_id == project_id]
    if plan_status:
        filters.append(ExecutionPlan.status == plan_status)
    if trigger:
        filters.append(ExecutionPlan.trigger == trigger)
    if branch:
        filters.append(ExecutionPlan.branch == branch)

    total = await session.scalar(select(func.count()).select_from(ExecutionPlan).where(*filters)) or 0
    rows = await session.scalars(
        select(ExecutionPlan)
        .where(*filters)
        .order_by(ExecutionPlan.created_at.desc())
        .limit(limit)
        .offset(offset)
    )
    return ExecutionPlanPage(
        items=[ExecutionPlanRead.model_validate(row) for row in rows.all()],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/projects/{project_id}/execution-plans/{plan_id}", response_model=ExecutionPlanDetailRead)
async def get_execution_plan(
    project_id: UUID,
    plan_id: UUID,
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> ExecutionPlanDetailRead:
    await ensure_project(session, project_id, principal.organization_id)
    plan = await ensure_execution_plan(session, project_id, plan_id)

    steps = await session.scalars(
        select(ExecutionStep).where(ExecutionStep.plan_id == plan_id).order_by(ExecutionStep.sequence.asc())
    )
    sandboxes = await session.scalars(
        select(SandboxSession).where(SandboxSession.plan_id == plan_id).order_by(SandboxSession.created_at.asc())
    )

    quality = await session.scalar(
        select(QualityScore)
        .where(QualityScore.plan_id == plan_id)
        .order_by(QualityScore.created_at.desc())
        .limit(1)
    )

    detail = ExecutionPlanDetailRead.model_validate(plan)
    detail.steps = [ExecutionStepRead.model_validate(row) for row in steps.all()]
    detail.sandbox_sessions = [SandboxSessionRead.model_validate(row) for row in sandboxes.all()]
    detail.quality = QualityScoreRead.model_validate(quality) if quality else None
    return detail


@router.get("/projects/{project_id}/execution-plans/{plan_id}/timeline", response_model=ExecutionTimelineRead)
async def get_execution_plan_timeline(
    project_id: UUID,
    plan_id: UUID,
    include_logs: bool = Query(default=True),
    log_limit: int = Query(default=200, ge=0, le=2000),
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> ExecutionTimelineRead:
    """
    Steps, sandbox sessions and logs merged into one ordered view.

    Logs are capped rather than unbounded: a long run emits thousands of lines,
    and a timeline that grows without limit stops being renderable. The full
    stream is available from the paginated logs route.
    """
    await ensure_project(session, project_id, principal.organization_id)
    await ensure_execution_plan(session, project_id, plan_id)

    steps = (
        await session.scalars(
            select(ExecutionStep).where(ExecutionStep.plan_id == plan_id).order_by(ExecutionStep.sequence.asc())
        )
    ).all()
    sandboxes = (
        await session.scalars(
            select(SandboxSession).where(SandboxSession.plan_id == plan_id).order_by(SandboxSession.created_at.asc())
        )
    ).all()

    logs = []
    if include_logs and log_limit:
        logs = (
            await session.scalars(
                select(ExecutionLog)
                .where(ExecutionLog.plan_id == plan_id)
                .order_by(ExecutionLog.created_at.asc())
                .limit(log_limit)
            )
        ).all()

    entries = build_timeline(steps=steps, sandbox_sessions=sandboxes, logs=logs, include_logs=include_logs)
    return ExecutionTimelineRead(
        plan_id=plan_id,
        entries=[TimelineEntryRead(**entry.to_dict()) for entry in entries],
        summary=summarise_timeline(entries),
    )


@router.get("/projects/{project_id}/execution-plans/{plan_id}/logs", response_model=ExecutionLogPage)
async def list_execution_plan_logs(
    project_id: UUID,
    plan_id: UUID,
    limit: int = Query(default=200, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
    level: str | None = Query(default=None),
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> ExecutionLogPage:
    """Oldest first, so a client can tail forward by advancing the offset."""
    await ensure_project(session, project_id, principal.organization_id)
    await ensure_execution_plan(session, project_id, plan_id)

    filters = [ExecutionLog.plan_id == plan_id]
    if level:
        filters.append(ExecutionLog.level == level)

    total = await session.scalar(select(func.count()).select_from(ExecutionLog).where(*filters)) or 0
    rows = await session.scalars(
        select(ExecutionLog).where(*filters).order_by(ExecutionLog.created_at.asc()).limit(limit).offset(offset)
    )
    return ExecutionLogPage(
        items=[ExecutionLogRead.model_validate(row) for row in rows.all()],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/projects/{project_id}/execution-plans/{plan_id}/artifacts", response_model=list[ExecutionArtifactRead])
async def list_execution_plan_artifacts(
    project_id: UUID,
    plan_id: UUID,
    kind: str | None = Query(default=None),
    principal: Principal = Depends(get_current_principal),
    session: AsyncSession = Depends(get_session),
) -> list[ExecutionArtifactRead]:
    await ensure_project(session, project_id, principal.organization_id)
    await ensure_execution_plan(session, project_id, plan_id)

    filters = [ExecutionArtifact.plan_id == plan_id]
    if kind:
        filters.append(ExecutionArtifact.kind == kind)

    rows = await session.scalars(
        select(ExecutionArtifact).where(*filters).order_by(ExecutionArtifact.created_at.asc())
    )
    return [ExecutionArtifactRead.model_validate(row) for row in rows.all()]
