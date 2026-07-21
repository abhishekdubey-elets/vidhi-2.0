from __future__ import annotations

import hmac
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from typing import Any
from urllib.parse import urlencode
from uuid import UUID

import httpx
import jwt

from app.core.config import get_settings

GITHUB_API_URL = "https://api.github.com"
GITHUB_API_VERSION = "2022-11-28"
GITHUB_APP_INSTALL_AUDIENCE = "qautoai-github-app-install"
GITHUB_APP_INSTALL_COOKIE = "qautoai_github_app_install"


class GitHubAppError(ValueError):
    pass


def github_app_is_configured() -> bool:
    settings = get_settings()
    return bool(
        settings.github_app_id
        and settings.github_app_slug
        and settings.github_app_private_key
        and settings.github_app_webhook_secret
        and settings.github_app_install_redirect_url
        and settings.github_app_setup_url
    )


def app_installation_page_url() -> str:
    settings = get_settings()
    if not github_app_is_configured():
        raise GitHubAppError("GitHub App is not configured on this server")
    return f"https://github.com/apps/{settings.github_app_slug}/installations/new"


def create_installation_state(attempt_id: UUID) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    return jwt.encode(
        {"attempt_id": str(attempt_id), "aud": GITHUB_APP_INSTALL_AUDIENCE, "iat": now, "exp": now + timedelta(minutes=10)},
        settings.jwt_secret,
        algorithm=settings.jwt_algorithm,
    )


def parse_installation_state(state: str) -> UUID:
    settings = get_settings()
    try:
        payload = jwt.decode(
            state,
            settings.jwt_secret,
            algorithms=[settings.jwt_algorithm],
            audience=GITHUB_APP_INSTALL_AUDIENCE,
        )
        return UUID(payload["attempt_id"])
    except (jwt.PyJWTError, KeyError, ValueError) as exc:
        raise GitHubAppError("GitHub App installation request is invalid or expired") from exc


def installation_redirect_url(attempt_id: UUID) -> str:
    settings = get_settings()
    if not github_app_is_configured() or not settings.github_app_install_redirect_url:
        raise GitHubAppError("GitHub App is not configured on this server")
    return f"{settings.github_app_install_redirect_url}?{urlencode({'state': create_installation_state(attempt_id)})}"


def create_app_jwt() -> str:
    settings = get_settings()
    if not github_app_is_configured() or not settings.github_app_private_key or not settings.github_app_id:
        raise GitHubAppError("GitHub App is not configured on this server")
    now = datetime.now(timezone.utc)
    private_key = settings.github_app_private_key.replace("\\n", "\n")
    try:
        return jwt.encode(
            {"iat": now - timedelta(seconds=60), "exp": now + timedelta(minutes=9), "iss": settings.github_app_id},
            private_key,
            algorithm="RS256",
        )
    except (jwt.PyJWTError, ValueError) as exc:
        raise GitHubAppError("QAUTOAI_GITHUB_APP_PRIVATE_KEY is invalid") from exc


def verify_webhook_signature(payload: bytes, signature: str | None) -> bool:
    settings = get_settings()
    # Repository (OAuth) webhooks sign with `github_webhook_secret`; the GitHub
    # App uses its own secret. Accept whichever is configured.
    secret = settings.github_webhook_secret or settings.github_app_webhook_secret
    if not secret or not signature or not signature.startswith("sha256="):
        return False
    expected = "sha256=" + hmac.new(secret.encode("utf-8"), payload, sha256).hexdigest()
    return hmac.compare_digest(expected, signature)


def app_headers(app_jwt: str) -> dict[str, str]:
    return {
        "accept": "application/vnd.github+json",
        "authorization": f"Bearer {app_jwt}",
        "x-github-api-version": GITHUB_API_VERSION,
    }


async def github_app_request(method: str, path: str, *, app_jwt: str, body: dict[str, Any] | None = None) -> Any:
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(20.0)) as client:
            response = await client.request(
                method,
                f"{GITHUB_API_URL}{path}",
                headers=app_headers(app_jwt),
                json=body,
            )
    except httpx.HTTPError as exc:
        raise GitHubAppError("GitHub App service could not be reached") from exc
    if response.status_code == 404:
        raise GitHubAppError("GitHub App installation was not found")
    if response.status_code in {401, 403}:
        raise GitHubAppError("GitHub denied the GitHub App request")
    if response.is_error:
        raise GitHubAppError("GitHub App request failed")
    try:
        return response.json()
    except ValueError as exc:
        raise GitHubAppError("GitHub App returned an invalid response") from exc


async def get_installation(installation_id: str) -> dict[str, Any]:
    payload = await github_app_request("GET", f"/app/installations/{installation_id}", app_jwt=create_app_jwt())
    if not isinstance(payload, dict) or not isinstance(payload.get("id"), int):
        raise GitHubAppError("GitHub App installation response was invalid")
    return payload


async def installation_access_token(installation_id: str) -> str:
    payload = await github_app_request(
        "POST", f"/app/installations/{installation_id}/access_tokens", app_jwt=create_app_jwt(), body={}
    )
    token = payload.get("token") if isinstance(payload, dict) else None
    if not isinstance(token, str) or not token:
        raise GitHubAppError("GitHub App did not return an installation access token")
    return token


async def list_installation_repositories(installation_id: str) -> list[dict[str, Any]]:
    access_token = await installation_access_token(installation_id)
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(20.0)) as client:
            response = await client.get(
                f"{GITHUB_API_URL}/installation/repositories",
                headers={
                    "accept": "application/vnd.github+json",
                    "authorization": f"Bearer {access_token}",
                    "x-github-api-version": GITHUB_API_VERSION,
                },
                params={"per_page": 100},
            )
    except httpx.HTTPError as exc:
        raise GitHubAppError("GitHub App service could not be reached") from exc
    if response.is_error:
        raise GitHubAppError("GitHub denied repository access for this installation")
    try:
        payload = response.json()
    except ValueError as exc:
        raise GitHubAppError("GitHub App returned an invalid repository response") from exc
    repositories = payload.get("repositories") if isinstance(payload, dict) else None
    if not isinstance(repositories, list):
        raise GitHubAppError("GitHub App repositories response was invalid")
    return [repository for repository in repositories if isinstance(repository, dict)]
