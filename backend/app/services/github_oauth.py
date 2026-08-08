from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import quote, urlencode, urlparse
from uuid import UUID

import httpx
import jwt
from cryptography.fernet import Fernet, InvalidToken

from app.core.config import get_settings

GITHUB_AUTHORIZE_URL = "https://github.com/login/oauth/authorize"
GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token"
GITHUB_API_URL = "https://api.github.com"
GITHUB_API_VERSION = "2022-11-28"
GITHUB_OAUTH_AUDIENCE = "qautoai-github-oauth"


class GitHubOAuthError(ValueError):
    pass


def github_is_configured() -> bool:
    settings = get_settings()
    return bool(
        settings.github_oauth_client_id
        and settings.github_oauth_client_secret
        and settings.github_oauth_callback_url
        and settings.integration_encryption_key
    )


def credential_cipher() -> Fernet:
    settings = get_settings()
    if not settings.integration_encryption_key:
        raise GitHubOAuthError("GitHub integration encryption is not configured")
    try:
        return Fernet(settings.integration_encryption_key.encode("ascii"))
    except (TypeError, ValueError) as exc:
        raise GitHubOAuthError("QAUTOAI_INTEGRATION_ENCRYPTION_KEY must be a valid Fernet key") from exc


def encrypt_credentials(credentials: dict[str, Any]) -> str:
    import json

    return credential_cipher().encrypt(json.dumps(credentials, separators=(",", ":")).encode("utf-8")).decode("ascii")


def decrypt_credentials(encrypted_credentials: str | None) -> dict[str, Any]:
    import json

    if not encrypted_credentials:
        raise GitHubOAuthError("GitHub integration credentials are unavailable")
    try:
        decoded = credential_cipher().decrypt(encrypted_credentials.encode("ascii"))
        credentials = json.loads(decoded.decode("utf-8"))
    except (InvalidToken, UnicodeDecodeError, ValueError, TypeError) as exc:
        raise GitHubOAuthError("GitHub integration credentials could not be decrypted") from exc
    if not isinstance(credentials, dict) or not isinstance(credentials.get("access_token"), str):
        raise GitHubOAuthError("GitHub integration credentials are invalid")
    return credentials


def create_oauth_state(user_id: UUID, organization_id: UUID) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    return jwt.encode(
        {
            "sub": str(user_id),
            "org_id": str(organization_id),
            "aud": GITHUB_OAUTH_AUDIENCE,
            "iat": now,
            "exp": now + timedelta(minutes=10),
        },
        settings.jwt_secret,
        algorithm=settings.jwt_algorithm,
    )


def parse_oauth_state(state: str) -> tuple[UUID, UUID]:
    settings = get_settings()
    try:
        payload = jwt.decode(
            state,
            settings.jwt_secret,
            algorithms=[settings.jwt_algorithm],
            audience=GITHUB_OAUTH_AUDIENCE,
        )
        return UUID(payload["sub"]), UUID(payload["org_id"])
    except (jwt.PyJWTError, KeyError, ValueError) as exc:
        raise GitHubOAuthError("GitHub OAuth state is invalid or expired") from exc


def authorization_url(user_id: UUID, organization_id: UUID) -> str:
    settings = get_settings()
    if not github_is_configured():
        raise GitHubOAuthError("GitHub OAuth is not configured on this server")
    credential_cipher()
    query = urlencode(
        {
            "client_id": settings.github_oauth_client_id,
            "redirect_uri": settings.github_oauth_callback_url,
            "scope": "repo read:org",
            "state": create_oauth_state(user_id, organization_id),
        }
    )
    return f"{GITHUB_AUTHORIZE_URL}?{query}"


async def exchange_code(code: str) -> dict[str, Any]:
    settings = get_settings()
    if not github_is_configured():
        raise GitHubOAuthError("GitHub OAuth is not configured on this server")
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(15.0)) as client:
            response = await client.post(
                GITHUB_TOKEN_URL,
                headers={"accept": "application/json"},
                data={
                    "client_id": settings.github_oauth_client_id,
                    "client_secret": settings.github_oauth_client_secret,
                    "code": code,
                    "redirect_uri": settings.github_oauth_callback_url,
                },
            )
    except httpx.HTTPError as exc:
        raise GitHubOAuthError("GitHub authorization service could not be reached") from exc
    try:
        payload = response.json()
    except ValueError as exc:
        raise GitHubOAuthError("GitHub returned an invalid OAuth token response") from exc
    if response.is_error or not isinstance(payload, dict) or not payload.get("access_token"):
        raise GitHubOAuthError(str(payload.get("error_description") or payload.get("error") or "GitHub authorization failed"))
    return payload


def github_headers(access_token: str) -> dict[str, str]:
    return {
        "accept": "application/vnd.github+json",
        "authorization": f"Bearer {access_token}",
        "x-github-api-version": GITHUB_API_VERSION,
    }


async def get_authenticated_user(access_token: str) -> dict[str, Any]:
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(15.0)) as client:
            response = await client.get(f"{GITHUB_API_URL}/user", headers=github_headers(access_token))
    except httpx.HTTPError as exc:
        raise GitHubOAuthError("GitHub account details could not be retrieved") from exc
    if response.is_error:
        raise GitHubOAuthError("GitHub account details could not be retrieved")
    payload = response.json()
    if not isinstance(payload, dict) or not isinstance(payload.get("login"), str):
        raise GitHubOAuthError("GitHub account details were invalid")
    return payload


async def list_repositories(access_token: str) -> list[dict[str, Any]]:
    payload = await github_get(
        access_token,
        "/user/repos",
        {"affiliation": "owner,collaborator,organization_member", "per_page": 100, "sort": "updated", "direction": "desc"},
    )
    if not isinstance(payload, list):
        raise GitHubOAuthError("GitHub repositories response was invalid")
    return [repository for repository in payload if isinstance(repository, dict)]


async def get_repository(access_token: str, full_name: str) -> dict[str, Any]:
    if "/" not in full_name or full_name.startswith("/") or full_name.endswith("/"):
        raise GitHubOAuthError("GitHub repository name must use owner/repository format")
    payload = await github_get(access_token, f"/repos/{quote(full_name, safe='/')}")
    if not isinstance(payload, dict) or not isinstance(payload.get("clone_url"), str):
        raise GitHubOAuthError("GitHub repository response was invalid")
    return payload


def repository_full_name(repository_url: str) -> str:
    parsed = urlparse(repository_url)
    if parsed.hostname not in {"github.com", "www.github.com"}:
        raise GitHubOAuthError("Attached repository must use a GitHub URL")
    parts = [part for part in parsed.path.strip("/").split("/") if part]
    if len(parts) != 2:
        raise GitHubOAuthError("Attached repository URL is invalid")
    owner, repository = parts
    if repository.endswith(".git"):
        repository = repository[:-4]
    if not owner or not repository:
        raise GitHubOAuthError("Attached repository URL is invalid")
    return f"{owner}/{repository}"


async def github_get(access_token: str, path: str, params: dict[str, Any] | None = None) -> Any:
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(20.0)) as client:
            response = await client.get(f"{GITHUB_API_URL}{path}", headers=github_headers(access_token), params=params)
    except httpx.HTTPError as exc:
        raise GitHubOAuthError("GitHub could not be reached. Check the backend network connection and retry.") from exc
    if response.status_code == 404:
        raise GitHubOAuthError("GitHub resource was not found or is not accessible")
    if response.status_code == 403:
        raise GitHubOAuthError("GitHub denied this request or rate limited the integration")
    if response.is_error:
        raise GitHubOAuthError("GitHub request failed")
    try:
        return response.json()
    except ValueError as exc:
        raise GitHubOAuthError("GitHub returned an invalid response") from exc


async def list_branches(access_token: str, full_name: str) -> list[dict[str, Any]]:
    payload = await github_get(access_token, f"/repos/{quote(full_name, safe='/')}/branches", {"per_page": 100})
    if not isinstance(payload, list):
        raise GitHubOAuthError("GitHub branches response was invalid")
    return [branch for branch in payload if isinstance(branch, dict) and isinstance(branch.get("name"), str)]


async def get_repository_tree(access_token: str, full_name: str, branch: str) -> dict[str, Any]:
    payload = await github_get(
        access_token,
        f"/repos/{quote(full_name, safe='/')}/git/trees/{quote(branch, safe='')}",
        {"recursive": "1"},
    )
    if not isinstance(payload, dict) or not isinstance(payload.get("tree"), list):
        raise GitHubOAuthError("GitHub repository tree response was invalid")
    return payload


async def get_file_content(access_token: str, full_name: str, path: str, branch: str) -> str:
    import base64

    payload = await github_get(
        access_token,
        f"/repos/{quote(full_name, safe='/')}/contents/{quote(path, safe='/')}",
        {"ref": branch},
    )
    if not isinstance(payload, dict) or payload.get("encoding") != "base64" or not isinstance(payload.get("content"), str):
        raise GitHubOAuthError("GitHub file response was invalid")
    try:
        return base64.b64decode(payload["content"]).decode("utf-8")
    except (ValueError, UnicodeDecodeError) as exc:
        raise GitHubOAuthError("GitHub source file could not be decoded") from exc


async def list_recent_commits(access_token: str, full_name: str, branch: str) -> list[dict[str, Any]]:
    payload = await github_get(
        access_token,
        f"/repos/{quote(full_name, safe='/')}/commits",
        {"sha": branch, "per_page": 25},
    )
    if not isinstance(payload, list):
        raise GitHubOAuthError("GitHub commits response was invalid")
    return [commit for commit in payload if isinstance(commit, dict)]


async def list_open_pull_requests(access_token: str, full_name: str) -> list[dict[str, Any]]:
    payload = await github_get(
        access_token,
        f"/repos/{quote(full_name, safe='/')}/pulls",
        {"state": "open", "per_page": 50},
    )
    if not isinstance(payload, list):
        raise GitHubOAuthError("GitHub pull requests response was invalid")
    return [pull_request for pull_request in payload if isinstance(pull_request, dict)]


async def create_pull_request_comment(access_token: str, full_name: str, pull_request_number: int, body: str) -> None:
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(20.0)) as client:
            response = await client.post(
                f"{GITHUB_API_URL}/repos/{quote(full_name, safe='/')}/issues/{pull_request_number}/comments",
                headers=github_headers(access_token),
                json={"body": body},
            )
    except httpx.HTTPError as exc:
        raise GitHubOAuthError("GitHub pull request comment could not be posted") from exc
    if response.is_error:
        raise GitHubOAuthError("GitHub denied the pull request comment request")


async def create_pull_request_review(
    access_token: str, full_name: str, pull_request_number: int, body: str, event: str
) -> None:
    """
    Submit a formal review on a pull request.

    Distinct from `create_pull_request_comment`: a review carries a state
    (`COMMENT` / `REQUEST_CHANGES`) that shows in the PR's review sidebar and, for
    `REQUEST_CHANGES`, blocks merge where the repository requires resolution. A
    plain issue comment carries no state at all.
    """
    if event not in {"COMMENT", "REQUEST_CHANGES"}:
        # APPROVE is deliberately not accepted here; see `review_event`.
        raise GitHubOAuthError("Pull request review event must be COMMENT or REQUEST_CHANGES")
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(20.0)) as client:
            response = await client.post(
                f"{GITHUB_API_URL}/repos/{quote(full_name, safe='/')}/pulls/{pull_request_number}/reviews",
                headers=github_headers(access_token),
                json={"body": body, "event": event},
            )
    except httpx.HTTPError as exc:
        raise GitHubOAuthError("GitHub pull request review could not be submitted") from exc
    if response.is_error:
        raise GitHubOAuthError("GitHub denied the pull request review request")


async def create_check_run(
    access_token: str,
    full_name: str,
    *,
    head_sha: str,
    name: str,
    conclusion: str,
    output: dict[str, str],
    details_url: str | None = None,
) -> dict[str, Any]:
    """
    Publish a completed check run against a commit.

    Requires a GitHub *App* installation token with `checks: write` — the checks
    API is not available to OAuth tokens, so the caller must gate on the
    integration provider rather than relying on the error surfacing here.

    Always posted as `completed`: the pipeline only reaches this point once the
    run has produced a verdict, so there is no in-progress state worth showing.
    """
    payload: dict[str, Any] = {
        "name": name,
        "head_sha": head_sha,
        "status": "completed",
        "conclusion": conclusion,
        "completed_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "output": output,
    }
    if details_url:
        payload["details_url"] = details_url
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(20.0)) as client:
            response = await client.post(
                f"{GITHUB_API_URL}/repos/{quote(full_name, safe='/')}/check-runs",
                headers=github_headers(access_token),
                json=payload,
            )
    except httpx.HTTPError as exc:
        raise GitHubOAuthError("GitHub check run could not be created") from exc
    if response.status_code in {403, 404}:
        # The usual cause is an installation without `checks: write`, which reads
        # as "not found" rather than a permission error on this endpoint.
        raise GitHubOAuthError("GitHub denied the check run request; the installation may lack 'checks: write'")
    if response.is_error:
        raise GitHubOAuthError("GitHub check run request failed")
    try:
        result = response.json()
    except ValueError as exc:
        raise GitHubOAuthError("GitHub returned an invalid check run response") from exc
    return result if isinstance(result, dict) else {}


# --- Repository webhooks --------------------------------------------------
#
# Managing a repository's push/PR webhook requires the token to carry the
# `admin:repo_hook` (or `repo`) scope. A 403 here usually means that scope is
# missing, which the manager surfaces rather than swallowing.


async def _github_mutate(
    access_token: str, method: str, path: str, body: dict[str, Any] | None = None
) -> Any:
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(20.0)) as client:
            response = await client.request(
                method, f"{GITHUB_API_URL}{path}", headers=github_headers(access_token), json=body
            )
    except httpx.HTTPError as exc:
        raise GitHubOAuthError("GitHub could not be reached. Check the backend network connection and retry.") from exc
    if response.status_code == 404:
        raise GitHubOAuthError("GitHub resource was not found or is not accessible")
    if response.status_code == 403:
        raise GitHubOAuthError("GitHub denied this request — the token likely lacks the 'admin:repo_hook' scope")
    if response.is_error:
        raise GitHubOAuthError(f"GitHub request failed ({response.status_code})")
    if response.status_code == 204 or not response.content:
        return None
    try:
        return response.json()
    except ValueError:
        return None


def _hook_config(url: str, secret: str | None) -> dict[str, Any]:
    config = {"url": url, "content_type": "json", "insecure_ssl": "0"}
    # GitHub never echoes the secret back, so it is only ever written, and the
    # manager re-writes it on every sync to guarantee it matches our receiver.
    if secret:
        config["secret"] = secret
    return config


async def list_repository_hooks(access_token: str, full_name: str) -> list[dict[str, Any]]:
    payload = await github_get(access_token, f"/repos/{quote(full_name, safe='/')}/hooks", {"per_page": 100})
    if not isinstance(payload, list):
        raise GitHubOAuthError("GitHub webhooks response was invalid")
    return [hook for hook in payload if isinstance(hook, dict)]


async def create_repository_hook(
    access_token: str, full_name: str, url: str, secret: str | None, events: list[str]
) -> dict[str, Any]:
    payload = await _github_mutate(
        access_token,
        "POST",
        f"/repos/{quote(full_name, safe='/')}/hooks",
        {"name": "web", "active": True, "events": events, "config": _hook_config(url, secret)},
    )
    if not isinstance(payload, dict):
        raise GitHubOAuthError("GitHub returned an invalid webhook on creation")
    return payload


async def update_repository_hook(
    access_token: str,
    full_name: str,
    hook_id: int,
    url: str,
    secret: str | None,
    events: list[str],
    active: bool = True,
) -> dict[str, Any]:
    payload = await _github_mutate(
        access_token,
        "PATCH",
        f"/repos/{quote(full_name, safe='/')}/hooks/{hook_id}",
        {"active": active, "events": events, "config": _hook_config(url, secret)},
    )
    if not isinstance(payload, dict):
        raise GitHubOAuthError("GitHub returned an invalid webhook on update")
    return payload


async def delete_repository_hook(access_token: str, full_name: str, hook_id: int) -> None:
    await _github_mutate(access_token, "DELETE", f"/repos/{quote(full_name, safe='/')}/hooks/{hook_id}")


async def ping_repository_hook(access_token: str, full_name: str, hook_id: int) -> None:
    await _github_mutate(access_token, "POST", f"/repos/{quote(full_name, safe='/')}/hooks/{hook_id}/pings")


async def list_hook_deliveries(
    access_token: str, full_name: str, hook_id: int, per_page: int = 30
) -> list[dict[str, Any]]:
    payload = await github_get(
        access_token, f"/repos/{quote(full_name, safe='/')}/hooks/{hook_id}/deliveries", {"per_page": per_page}
    )
    if not isinstance(payload, list):
        raise GitHubOAuthError("GitHub webhook deliveries response was invalid")
    return [delivery for delivery in payload if isinstance(delivery, dict)]


async def redeliver_hook_delivery(access_token: str, full_name: str, hook_id: int, delivery_id: int) -> None:
    await _github_mutate(
        access_token,
        "POST",
        f"/repos/{quote(full_name, safe='/')}/hooks/{hook_id}/deliveries/{delivery_id}/attempts",
    )
