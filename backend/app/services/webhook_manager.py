"""
Automatic repository-webhook lifecycle.

Users should never hand-configure a webhook. When a repository is connected this
detects whether our webhook already exists, creates it if missing, keeps its URL,
events and secret in sync, and deletes it when the repository is disconnected.
It also reports real delivery health (from the provider's own delivery log) so
the UI can show whether events are actually arriving.

Everything here reflects the provider's real state — hooks are detected by
listing them, health comes from actual delivery records, and nothing is assumed
when the provider cannot be reached; the failure is reported instead.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone

from app.core.config import get_settings
from app.db.models import Repository
from app.services import github_oauth
from app.services.github_oauth import GitHubOAuthError, repository_full_name

# Pipeline triggers, in the user's vocabulary. A "merge" is a pull_request that
# closed with merged=true, so it shares the pull_request subscription with
# "pull_request" but is distinguished by the worker's delivery filter.
ALLOWED_TRIGGERS = ("push", "pull_request", "merge")
DEFAULT_TRIGGERS = ["push", "pull_request"]

# The GitHub webhook events needed to observe a set of triggers.
ALLOWED_EVENTS = ("push", "pull_request")
DEFAULT_EVENTS = ["push", "pull_request"]


def normalise_triggers(triggers: list[str] | None) -> list[str]:
    """Keep only supported triggers, de-duplicated and ordered; never empty."""
    if not triggers:
        return list(DEFAULT_TRIGGERS)
    chosen = [trigger for trigger in ALLOWED_TRIGGERS if trigger in set(triggers)]
    return chosen or list(DEFAULT_TRIGGERS)


def events_for_triggers(triggers: list[str]) -> list[str]:
    """Map triggers onto the webhook events GitHub must send to observe them."""
    events: list[str] = []
    if "push" in triggers:
        events.append("push")
    if "pull_request" in triggers or "merge" in triggers:
        events.append("pull_request")
    return events or list(DEFAULT_EVENTS)


@dataclass
class WebhookStatus:
    provider: str
    configured: bool  # a managed webhook exists on the provider
    callback_url: str | None
    hook_id: int | None
    active: bool
    events: list[str] = field(default_factory=list)
    triggers: list[str] = field(default_factory=list)
    secret_configured: bool = False  # the server has a signing secret set
    # healthy | unreachable | invalid_secret | no_deliveries | not_configured | error
    status: str = "not_configured"
    message: str = ""
    last_delivery_at: str | None = None
    last_success_at: str | None = None
    last_failure_at: str | None = None
    failure_reason: str | None = None

    def to_dict(self) -> dict:
        return asdict(self)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def callback_url(provider: str) -> str | None:
    settings = get_settings()
    if provider == "github":
        return settings.github_webhook_url
    if provider == "gitlab":
        return settings.gitlab_webhook_url
    return None


def _github_secret() -> str | None:
    # The receiver validates every delivery against this secret, so managed hooks
    # must use exactly it. Prefer the standalone webhook secret (set by
    # `qautoai dev` and OAuth-only setups) over the GitHub App's. Empty means
    # signatures cannot be verified.
    settings = get_settings()
    return settings.github_webhook_secret or settings.github_app_webhook_secret


def _store(repository: Repository, *, hook_id: int | None, url: str | None, events: list[str],
           triggers: list[str], active: bool, secret_set: bool, last_error: str | None) -> None:
    repository.webhook = {
        "provider": repository.provider,
        "hook_id": hook_id,
        "url": url,
        "events": events,
        "triggers": triggers,
        "active": active,
        "secret_set": secret_set,
        "synced_at": _now_iso(),
        "last_error": last_error,
    }


async def ensure_webhook(
    session, repository: Repository, access_token: str, desired_triggers: list[str] | None = None
) -> dict:
    """
    Make the repository's managed webhook match what it should be.

    Detects an existing hook pointing at our callback URL, creates it if missing,
    and updates it when the URL or events drift. `desired_triggers` chooses which
    pipeline triggers fire (push, pull_request and/or merge); it defaults to the
    repository's current choice, or push+pull_request for a new hook.

    Best-effort: a failure (missing scope, no callback URL configured, provider
    unreachable) is recorded on the repository rather than raised, so connecting a
    repository never fails just because webhook provisioning did.
    """
    provider = repository.provider
    url = callback_url(provider)
    # Fall back to whatever the repository already chose, so a plain re-sync
    # preserves the user's trigger choice rather than resetting it.
    triggers = normalise_triggers(desired_triggers or (repository.webhook or {}).get("triggers"))
    events = events_for_triggers(triggers)
    if not url:
        _store(repository, hook_id=None, url=None, events=events, triggers=triggers, active=False,
               secret_set=False, last_error="No webhook callback URL is configured on the server")
        await session.commit()
        return repository.webhook

    if provider != "github":
        # GitLab hooks are created by the attach flow directly; only GitHub is
        # fully managed here for now.
        return repository.webhook

    secret = _github_secret()
    try:
        full_name = repository_full_name(repository.url)
        hooks = await github_oauth.list_repository_hooks(access_token, full_name)
        existing = next((h for h in hooks if isinstance(h.get("config"), dict) and h["config"].get("url") == url), None)
        if existing is None:
            hook = await github_oauth.create_repository_hook(access_token, full_name, url, secret, events)
        else:
            drift = set(existing.get("events") or []) != set(events) or not existing.get("active", True)
            # Always re-assert the secret on create; only PATCH an existing hook
            # when the events, URL or active state actually drifted.
            hook = (
                await github_oauth.update_repository_hook(
                    access_token, full_name, int(existing["id"]), url, secret, events
                )
                if drift
                else existing
            )
        _store(repository, hook_id=int(hook["id"]), url=url, events=list(hook.get("events") or events),
               triggers=triggers, active=bool(hook.get("active", True)), secret_set=bool(secret), last_error=None)
    except GitHubOAuthError as exc:
        _store(repository, hook_id=repository.webhook.get("hook_id"), url=url, events=events,
               triggers=triggers, active=False, secret_set=bool(secret), last_error=str(exc))
    await session.commit()
    return repository.webhook


def delivery_matches_triggers(triggers: list[str], event_type: str, payload: dict) -> bool:
    """
    Whether a received delivery should start the pipeline, given the repo's triggers.

    A merge is a pull_request that closed with merged=true — so "merge" without
    "pull_request" runs only on merges, while "pull_request" runs on every PR
    update. Anything not matched is acknowledged and skipped, not processed.
    """
    triggers = normalise_triggers(triggers)
    event = (event_type or "").lower()
    if "push" in event:
        return "push" in triggers
    if "pull_request" in event or "merge_request" in event:
        if "pull_request" in triggers:
            return True
        if "merge" in triggers:
            pr = payload.get("pull_request") if isinstance(payload.get("pull_request"), dict) else {}
            attrs = payload.get("object_attributes") if isinstance(payload.get("object_attributes"), dict) else {}
            action = str(payload.get("action") or attrs.get("action") or "").lower()
            merged = bool(pr.get("merged")) or attrs.get("state") == "merged" or action == "merge"
            return (action in {"closed", "merge"} and merged) or attrs.get("state") == "merged"
        return False
    # Non push/PR events (releases, tags, pings) are not gated by these triggers.
    return True


async def delete_webhook(repository: Repository, access_token: str) -> None:
    """Remove the managed webhook. Best-effort — a repository must detach even if
    the provider call fails (an orphaned hook is preferable to a stuck detach)."""
    if repository.provider != "github":
        return
    hook_id = (repository.webhook or {}).get("hook_id")
    url = callback_url("github")
    try:
        full_name = repository_full_name(repository.url)
        if not hook_id and url:
            # Fall back to detecting our hook by URL if the id was never stored.
            hooks = await github_oauth.list_repository_hooks(access_token, full_name)
            match = next((h for h in hooks if isinstance(h.get("config"), dict) and h["config"].get("url") == url), None)
            hook_id = match.get("id") if match else None
        if hook_id:
            await github_oauth.delete_repository_hook(access_token, full_name, int(hook_id))
    except GitHubOAuthError:
        return


def _classify(deliveries: list[dict], *, secret_set: bool) -> tuple[str, str, str | None, str | None, str | None, str | None]:
    """(status, message, last_at, last_success_at, last_failure_at, failure_reason)."""
    if not deliveries:
        return ("no_deliveries", "The webhook exists but has not received any events yet.", None, None, None, None)

    def code(d: dict) -> int:
        value = d.get("status_code")
        return int(value) if isinstance(value, (int, float)) else 0

    latest = deliveries[0]
    last_at = latest.get("delivered_at")
    success = next((d for d in deliveries if 200 <= code(d) < 300), None)
    failure = next((d for d in deliveries if not (200 <= code(d) < 300)), None)
    last_success_at = success.get("delivered_at") if success else None
    last_failure_at = failure.get("delivered_at") if failure else None
    failure_reason = failure.get("status") if failure else None

    latest_code = code(latest)
    if 200 <= latest_code < 300:
        return ("healthy", "Events are being delivered and accepted.", last_at, last_success_at, last_failure_at, failure_reason)
    if latest_code == 401:
        reason = "The receiver rejected the signature." + ("" if secret_set else " No signing secret is configured on the server.")
        return ("invalid_secret", reason, last_at, last_success_at, last_failure_at, failure_reason or "Signature rejected (401)")
    if latest_code == 0 or (latest.get("status") and "connect" in str(latest["status"]).lower()):
        return ("unreachable", "The endpoint could not be reached from the provider.", last_at, last_success_at, last_failure_at, failure_reason or latest.get("status"))
    return ("unreachable", f"The last delivery failed ({latest.get('status') or latest_code}).", last_at, last_success_at, last_failure_at, failure_reason or latest.get("status"))


async def webhook_status(repository: Repository, access_token: str) -> WebhookStatus:
    """
    Live status for the repository's managed webhook.

    Resilient by design: any provider error is returned as an `error`/`unreachable`
    status with the message, so the UI always renders rather than 500-ing.
    """
    provider = repository.provider
    url = callback_url(provider)
    secret_set = bool(_github_secret()) if provider == "github" else True

    result = WebhookStatus(
        provider=provider, configured=False, callback_url=url, hook_id=None, active=False,
        events=[], triggers=normalise_triggers((repository.webhook or {}).get("triggers")),
        secret_configured=secret_set,
    )
    if not url:
        result.status = "not_configured"
        result.message = "No webhook callback URL is configured on this server."
        return result
    if provider != "github":
        result.status = "not_configured"
        result.message = "Automatic webhook management is available for GitHub repositories."
        return result

    try:
        full_name = repository_full_name(repository.url)
        hooks = await github_oauth.list_repository_hooks(access_token, full_name)
    except GitHubOAuthError as exc:
        result.status = "error"
        result.message = str(exc)
        return result

    hook = next((h for h in hooks if isinstance(h.get("config"), dict) and h["config"].get("url") == url), None)
    if hook is None:
        result.status = "not_configured"
        result.message = "No managed webhook is registered on this repository yet."
        return result

    result.configured = True
    result.hook_id = int(hook["id"])
    result.active = bool(hook.get("active", True))
    result.events = list(hook.get("events") or [])

    try:
        deliveries = await github_oauth.list_hook_deliveries(access_token, full_name, result.hook_id)
    except GitHubOAuthError as exc:
        result.status = "error"
        result.message = f"Webhook exists, but its delivery history could not be read: {exc}"
        return result

    (result.status, result.message, result.last_delivery_at, result.last_success_at,
     result.last_failure_at, result.failure_reason) = _classify(deliveries, secret_set=secret_set)
    if not result.active and result.status == "healthy":
        result.status = "unreachable"
        result.message = "The webhook is disabled on the provider."
    return result


async def test_webhook(repository: Repository, access_token: str) -> None:
    """Ask the provider to send a test ping to the managed webhook."""
    if repository.provider != "github":
        raise GitHubOAuthError("Test is only supported for GitHub repositories")
    hook_id = (repository.webhook or {}).get("hook_id")
    full_name = repository_full_name(repository.url)
    if not hook_id:
        url = callback_url("github")
        hooks = await github_oauth.list_repository_hooks(access_token, full_name)
        match = next((h for h in hooks if isinstance(h.get("config"), dict) and h["config"].get("url") == url), None)
        if not match:
            raise GitHubOAuthError("No managed webhook is registered on this repository")
        hook_id = match["id"]
    await github_oauth.ping_repository_hook(access_token, full_name, int(hook_id))


async def redeliver_last(repository: Repository, access_token: str, delivery_id: int | None = None) -> int:
    """Redeliver a specific delivery, or the most recent one. Returns its id."""
    if repository.provider != "github":
        raise GitHubOAuthError("Redelivery is only supported for GitHub repositories")
    hook_id = (repository.webhook or {}).get("hook_id")
    full_name = repository_full_name(repository.url)
    if not hook_id:
        raise GitHubOAuthError("No managed webhook is registered on this repository")
    if delivery_id is None:
        deliveries = await github_oauth.list_hook_deliveries(access_token, full_name, int(hook_id), per_page=1)
        if not deliveries:
            raise GitHubOAuthError("There are no deliveries to redeliver yet")
        delivery_id = int(deliveries[0]["id"])
    await github_oauth.redeliver_hook_delivery(access_token, full_name, int(hook_id), int(delivery_id))
    return int(delivery_id)
