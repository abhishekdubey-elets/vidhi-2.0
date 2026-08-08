from __future__ import annotations

import hmac
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import quote, urlencode, urlparse
from uuid import UUID

import httpx
import jwt

from app.core.config import get_settings
GITLAB_OAUTH_AUDIENCE = "qautoai-gitlab-oauth"


class GitLabOAuthError(ValueError):
    pass


def gitlab_is_configured() -> bool:
    settings = get_settings()
    return bool(
        settings.gitlab_base_url
        and settings.gitlab_oauth_client_id
        and settings.gitlab_oauth_client_secret
        and settings.gitlab_oauth_callback_url
        and settings.integration_encryption_key
    )


def gitlab_base_url() -> str:
    return get_settings().gitlab_base_url.rstrip("/")


def create_oauth_state(user_id: UUID, organization_id: UUID) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    return jwt.encode(
        {"sub": str(user_id), "org_id": str(organization_id), "aud": GITLAB_OAUTH_AUDIENCE, "iat": now, "exp": now + timedelta(minutes=10)},
        settings.jwt_secret,
        algorithm=settings.jwt_algorithm,
    )


def parse_oauth_state(state: str) -> tuple[UUID, UUID]:
    settings = get_settings()
    try:
        payload = jwt.decode(state, settings.jwt_secret, algorithms=[settings.jwt_algorithm], audience=GITLAB_OAUTH_AUDIENCE)
        return UUID(payload["sub"]), UUID(payload["org_id"])
    except (jwt.PyJWTError, KeyError, ValueError) as exc:
        raise GitLabOAuthError("GitLab OAuth state is invalid or expired") from exc


def authorization_url(user_id: UUID, organization_id: UUID) -> str:
    settings = get_settings()
    if not gitlab_is_configured():
        raise GitLabOAuthError("GitLab OAuth is not configured on this server")
    query = urlencode(
        {
            "client_id": settings.gitlab_oauth_client_id,
            "redirect_uri": settings.gitlab_oauth_callback_url,
            "response_type": "code",
            "scope": "read_user api",
            "state": create_oauth_state(user_id, organization_id),
        }
    )
    return f"{gitlab_base_url()}/oauth/authorize?{query}"


async def exchange_code(code: str) -> dict[str, Any]:
    settings = get_settings()
    if not gitlab_is_configured():
        raise GitLabOAuthError("GitLab OAuth is not configured on this server")
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(15.0)) as client:
            response = await client.post(
                f"{gitlab_base_url()}/oauth/token",
                data={
                    "client_id": settings.gitlab_oauth_client_id,
                    "client_secret": settings.gitlab_oauth_client_secret,
                    "code": code,
                    "grant_type": "authorization_code",
                    "redirect_uri": settings.gitlab_oauth_callback_url,
                },
            )
    except httpx.HTTPError as exc:
        raise GitLabOAuthError("GitLab authorization service could not be reached") from exc
    try:
        payload = response.json()
    except ValueError as exc:
        raise GitLabOAuthError("GitLab returned an invalid OAuth token response") from exc
    if response.is_error or not isinstance(payload, dict) or not isinstance(payload.get("access_token"), str):
        raise GitLabOAuthError(str(payload.get("error_description") or payload.get("error") or "GitLab authorization failed"))
    return payload


def gitlab_headers(access_token: str) -> dict[str, str]:
    return {"authorization": f"Bearer {access_token}"}


async def gitlab_request(method: str, path: str, access_token: str, *, params: dict[str, Any] | None = None, body: dict[str, Any] | None = None) -> Any:
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(20.0)) as client:
            response = await client.request(
                method, f"{gitlab_base_url()}/api/v4{path}", headers=gitlab_headers(access_token), params=params, json=body
            )
    except httpx.HTTPError as exc:
        raise GitLabOAuthError("GitLab could not be reached") from exc
    if response.status_code == 404:
        raise GitLabOAuthError("GitLab resource was not found or is not accessible")
    if response.status_code in {401, 403}:
        raise GitLabOAuthError("GitLab denied this request or rate limited the integration")
    if response.is_error:
        raise GitLabOAuthError("GitLab request failed")
    try:
        return response.json()
    except ValueError as exc:
        raise GitLabOAuthError("GitLab returned an invalid response") from exc


async def get_authenticated_user(access_token: str) -> dict[str, Any]:
    payload = await gitlab_request("GET", "/user", access_token)
    if not isinstance(payload, dict) or not isinstance(payload.get("username"), str):
        raise GitLabOAuthError("GitLab account details were invalid")
    return payload


async def list_repositories(access_token: str) -> list[dict[str, Any]]:
    payload = await gitlab_request(
        "GET", "/projects", access_token, params={"membership": "true", "simple": "true", "per_page": 100, "order_by": "last_activity_at", "sort": "desc"}
    )
    if not isinstance(payload, list):
        raise GitLabOAuthError("GitLab projects response was invalid")
    return [project for project in payload if isinstance(project, dict)]


async def get_repository(access_token: str, full_name: str) -> dict[str, Any]:
    payload = await gitlab_request("GET", f"/projects/{quote(full_name, safe='')}", access_token)
    if not isinstance(payload, dict) or not isinstance(payload.get("http_url_to_repo"), str):
        raise GitLabOAuthError("GitLab project response was invalid")
    return payload


async def create_project_hook(access_token: str, project_id: int, url: str, secret_token: str) -> dict[str, Any]:
    payload = await gitlab_request(
        "POST",
        f"/projects/{project_id}/hooks",
        access_token,
        body={"url": url, "token": secret_token, "push_events": True, "merge_requests_events": True, "enable_ssl_verification": True},
    )
    if not isinstance(payload, dict) or payload.get("id") is None:
        raise GitLabOAuthError("GitLab did not create the project webhook")
    return payload


async def create_merge_request_note(access_token: str, project_id: int, merge_request_iid: int, body: str) -> None:
    await gitlab_request(
        "POST", f"/projects/{project_id}/merge_requests/{merge_request_iid}/notes", access_token, body={"body": body}
    )


#: States GitLab accepts on a commit status. There is no `neutral`; see
#: `GITLAB_STATE_BY_CONCLUSION` in app.services.pr_review for how a
#: nothing-was-verified verdict is mapped onto these.
COMMIT_STATUS_STATES = {"pending", "running", "success", "failed", "canceled"}


async def create_commit_status(
    access_token: str,
    project_id: int,
    sha: str,
    *,
    state: str,
    name: str,
    description: str,
    ref: str | None = None,
    target_url: str | None = None,
) -> dict[str, Any]:
    """
    Attach an external status to a commit — GitLab's counterpart to a check run.

    The status shows on the merge request and, where the project requires
    pipelines to succeed, participates in the merge gate. `ref` is passed so the
    status lands on the branch's pipeline rather than being attached ambiguously
    when a commit belongs to more than one ref.
    """
    if state not in COMMIT_STATUS_STATES:
        raise GitLabOAuthError(f"GitLab commit status state must be one of {sorted(COMMIT_STATUS_STATES)}")
    body: dict[str, Any] = {"state": state, "name": name, "description": description[:255]}
    if ref:
        body["ref"] = ref
    if target_url:
        body["target_url"] = target_url
    payload = await gitlab_request("POST", f"/projects/{project_id}/statuses/{quote(sha, safe='')}", access_token, body=body)
    return payload if isinstance(payload, dict) else {}


def repository_full_name(repository_url: str) -> str:
    parsed = urlparse(repository_url)
    expected_host = urlparse(gitlab_base_url()).hostname
    if parsed.hostname != expected_host:
        raise GitLabOAuthError("Attached repository must use the configured GitLab URL")
    path = parsed.path.strip("/")
    if path.endswith(".git"):
        path = path[:-4]
    if not path:
        raise GitLabOAuthError("Attached GitLab repository URL is invalid")
    return path


def create_webhook_secret() -> str:
    import secrets

    return secrets.token_urlsafe(32)


def verify_webhook_token(expected_secret: str | None, received_token: str | None) -> bool:
    return bool(expected_secret and received_token and hmac.compare_digest(expected_secret, received_token))
