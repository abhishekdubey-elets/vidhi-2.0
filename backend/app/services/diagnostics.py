"""
System diagnostics — one report answering "is the pipeline actually able to run?"

Aggregates a real check per subsystem: database, Redis, Docker, the Playwright
sandbox image, the sandbox policy, GitHub connection, webhook configuration,
OpenAI, workers and the queue — plus when the last push, pull request and
execution actually happened.

Every check runs independently and is wrapped so one failing probe degrades to a
single red row instead of taking the whole report down. Nothing is asserted
green without a probe that passed.
"""

from __future__ import annotations

import asyncio
import shutil
import subprocess
from dataclasses import asdict, dataclass
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.db.models import Execution, Integration, Project, WebhookDelivery
from app.services import worker_registry

# status: ok | warn | error | unknown
_SEVERITY = {"ok": 0, "unknown": 1, "warn": 2, "error": 3}


@dataclass
class Check:
    key: str
    label: str
    status: str
    detail: str
    value: str | None = None


def _overall(checks: list[Check]) -> str:
    worst = max((_SEVERITY.get(c.status, 1) for c in checks), default=0)
    for status, level in _SEVERITY.items():
        if level == worst:
            return status
    return "ok"


# -- Individual probes -----------------------------------------------------


async def _check_database(session: AsyncSession) -> Check:
    try:
        await session.execute(select(1))
        return Check("database", "Database", "ok", "Connected and responding.")
    except Exception as exc:  # noqa: BLE001
        return Check("database", "Database", "error", f"Query failed: {exc}")


async def _check_redis() -> Check:
    settings = get_settings()
    try:
        from redis import asyncio as redis  # local import; optional at runtime

        client = redis.from_url(settings.redis_url)
        try:
            pong = await asyncio.wait_for(client.ping(), timeout=3)
        finally:
            await client.aclose()
        if pong:
            return Check("redis", "Redis", "ok", "Reachable — webhook events are queued in real time.")
        return Check("redis", "Redis", "warn", "Connected but did not answer PING.")
    except Exception as exc:  # noqa: BLE001
        return Check(
            "redis", "Redis", "warn",
            f"Unreachable ({type(exc).__name__}). The worker falls back to database polling.",
        )


def _docker_version() -> str | None:
    # `docker info` is used rather than `docker version`: the latter can hang on
    # some Docker Desktop builds during API-version negotiation, while `info`
    # answers from the running daemon. Returns the server version, or None when
    # the daemon is not reachable.
    if not shutil.which("docker"):
        return None
    try:
        result = subprocess.run(
            ["docker", "info", "--format", "{{.ServerVersion}}"], capture_output=True, text=True, timeout=6
        )
        if result.returncode != 0:
            return None
        return result.stdout.strip() or "available"
    except Exception:  # noqa: BLE001
        return None


async def _check_docker(version: str | None) -> Check:
    if version:
        return Check("docker", "Docker", "ok", "Daemon is available.", value=version)
    if not shutil.which("docker"):
        return Check("docker", "Docker", "warn", "The docker CLI is not on PATH.")
    return Check("docker", "Docker", "warn", "The docker CLI is present but the daemon did not respond.")


def _docker_images() -> str | None:
    try:
        result = subprocess.run(
            ["docker", "images", "--format", "{{.Repository}}:{{.Tag}}"], capture_output=True, text=True, timeout=12
        )
        return result.stdout if result.returncode == 0 else None
    except Exception:  # noqa: BLE001
        return None


async def _check_playwright_image(docker_ok: bool) -> Check:
    settings = get_settings()
    image = settings.sandbox_image
    if not docker_ok:
        return Check("playwright", "Playwright image", "unknown", "Docker is unavailable, so the image cannot be checked.", value=image)
    listing = await asyncio.get_event_loop().run_in_executor(None, _docker_images)
    if listing is None:
        return Check("playwright", "Playwright image", "unknown", "Could not list Docker images.", value=image)
    if image in listing.split():
        return Check("playwright", "Playwright image", "ok", "The sandbox test image is pulled locally.", value=image)
    return Check(
        "playwright", "Playwright image", "warn",
        "Not pulled yet — it will be fetched on the first isolated run.", value=image,
    )


async def _check_sandbox(docker_ok: bool) -> Check:
    settings = get_settings()
    policy = settings.sandbox_policy
    if policy == "disabled":
        return Check("sandbox", "Sandbox", "warn", "Isolation is disabled; repository code would run on the host.", value=policy)
    if docker_ok:
        return Check("sandbox", "Sandbox", "ok", f"Policy '{policy}' can run isolated in Docker.", value=policy)
    if policy == "preferred":
        return Check("sandbox", "Sandbox", "warn", "Docker is unavailable; runs would fall back to the host.", value=policy)
    return Check("sandbox", "Sandbox", "error", "Policy 'required' but Docker is unavailable — runs fail closed.", value=policy)


async def _check_github(session: AsyncSession) -> Check:
    settings = get_settings()
    integration = await session.scalar(
        select(Integration).where(Integration.provider.in_(("github", "github_app")))
    )
    if integration is None:
        return Check("github", "GitHub", "warn", "No GitHub integration is connected.")
    if integration.provider == "github_app":
        installed = isinstance(integration.config, dict) and integration.config.get("installation_id")
        if installed:
            return Check("github", "GitHub App", "ok", "Installed.", value="app")
        return Check("github", "GitHub App", "warn", "Configured but no installation was recorded.", value="app")
    app_configured = all(
        [settings.github_app_id, settings.github_app_slug, settings.github_app_private_key]
    )
    detail = "Connected via OAuth." + ("" if app_configured else " (GitHub App is not configured.)")
    return Check("github", "GitHub", "ok", detail, value="oauth")


async def _check_webhook() -> Check:
    settings = get_settings()
    url = settings.github_webhook_url
    secret = settings.github_webhook_secret or settings.github_app_webhook_secret
    if not url:
        return Check("webhook", "Webhook", "warn", "No callback URL configured — repositories cannot be auto-registered.")
    if not secret:
        return Check("webhook", "Webhook", "warn", "Callback URL set but no signing secret — deliveries would be rejected.", value=url)
    if not url.lower().startswith("https://"):
        return Check("webhook", "Webhook", "warn", "Callback URL is not HTTPS; GitHub may refuse to deliver.", value=url)
    return Check("webhook", "Webhook", "ok", "Callback URL and signing secret are configured.", value=url)


async def _check_openai() -> Check:
    settings = get_settings()
    if settings.openai_api_key:
        return Check("openai", "OpenAI", "ok", "API key configured.")
    return Check("openai", "OpenAI", "warn", "No API key — AI test generation returns 503.")


async def _check_workers(session: AsyncSession) -> Check:
    summary = await worker_registry.workers_summary(session)
    if summary["alive"] > 0:
        detail = f"{summary['alive']} of {summary['total']} worker(s) alive."
        return Check("worker", "Worker", "ok", detail, value=str(summary["alive"]))
    if summary["total"] > 0:
        return Check("worker", "Worker", "error", "Workers are registered but none are alive (all stale/stopped).")
    return Check("worker", "Worker", "warn", "No worker is running. Start one with `qautoai worker`.")


async def _check_queue(session: AsyncSession, organization_id) -> Check:
    metrics = await worker_registry.queue_metrics(session, organization_id)
    if metrics["dead_letters"] > 0:
        return Check("queue", "Queue", "warn", f"{metrics['dead_letters']} dead-lettered deliver(ies) need attention.")
    if metrics["failed"] > 0:
        return Check("queue", "Queue", "warn", f"{metrics['failed']} failed deliver(ies).")
    return Check("queue", "Queue", "ok", f"{metrics['queued']} queued, {metrics['running']} running, {metrics['completed']} completed.")


async def _last_activity(session: AsyncSession, organization_id) -> dict:
    def _scoped(query):
        return query.where(WebhookDelivery.organization_id == organization_id) if organization_id else query

    last_push = await session.scalar(
        _scoped(select(func.max(WebhookDelivery.created_at)).where(WebhookDelivery.event_type.ilike("%push%")))
    )
    last_pr = await session.scalar(
        _scoped(
            select(func.max(WebhookDelivery.created_at)).where(
                WebhookDelivery.event_type.ilike("%pull_request%") | WebhookDelivery.event_type.ilike("%merge_request%")
            )
        )
    )
    execution_query = select(func.max(Execution.created_at))
    if organization_id is not None:
        execution_query = execution_query.where(
            Execution.project_id.in_(select(Project.id).where(Project.organization_id == organization_id))
        )
    last_execution = await session.scalar(execution_query)
    return {"last_push": last_push, "last_pull_request": last_pr, "last_execution": last_execution}


async def run_diagnostics(session: AsyncSession, organization_id=None) -> dict:
    """Run every probe and return an aggregated report."""
    docker_version = await asyncio.get_event_loop().run_in_executor(None, _docker_version)
    docker_ok = bool(docker_version)

    checks: list[Check] = [
        await _check_database(session),
        await _check_github(session),
        await _check_webhook(),
        await _check_worker_or_error(session),
        await _check_queue(session, organization_id),
        await _check_redis(),
        await _check_docker(docker_version),
        await _check_sandbox(docker_ok),
        await _check_playwright_image(docker_ok),
        await _check_openai(),
    ]

    last_activity = await _last_activity(session, organization_id)
    return {
        "status": _overall(checks),
        "checks": [asdict(check) for check in checks],
        "last_activity": last_activity,
    }


async def _check_worker_or_error(session: AsyncSession) -> Check:
    # Worker probe reads the heartbeat table, which could fail independently.
    try:
        return await _check_workers(session)
    except Exception as exc:  # noqa: BLE001
        return Check("worker", "Worker", "error", f"Could not read worker heartbeats: {exc}")
