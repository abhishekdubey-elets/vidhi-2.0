"""
Webhook lifecycle: detect, create, update, delete, and classify real delivery
health. GitHub is faked, so these assert the manager's decisions deterministically
without touching a real repository.
"""

from __future__ import annotations

import asyncio
from types import SimpleNamespace

import pytest

from app.services import github_oauth, webhook_manager
from app.services.github_oauth import GitHubOAuthError

CALLBACK = "https://qa.example.com/api/v1/webhooks/github"


class FakeSession:
    async def commit(self):  # the manager only commits through the session
        return None


def _repo(webhook=None):
    return SimpleNamespace(
        provider="github",
        url="https://github.com/acme/store.git",
        webhook=webhook or {},
    )


@pytest.fixture
def configured(monkeypatch):
    """A server that has both a callback URL and a signing secret."""
    monkeypatch.setattr(
        webhook_manager,
        "get_settings",
        lambda: SimpleNamespace(
            github_webhook_url=CALLBACK,
            gitlab_webhook_url=None,
            github_webhook_secret="s3cret",
            github_app_webhook_secret=None,
        ),
    )


def _patch_github(monkeypatch, **fakes):
    for name, fn in fakes.items():
        monkeypatch.setattr(github_oauth, name, fn)


# -- ensure: create / detect / update -------------------------------------

def test_ensure_creates_webhook_when_none_exists(configured, monkeypatch):
    created = {}

    async def list_hooks(token, full):
        return []

    async def create_hook(token, full, url, secret, events):
        created.update(url=url, secret=secret, events=events)
        return {"id": 42, "active": True, "events": events, "config": {"url": url}}

    _patch_github(monkeypatch, list_repository_hooks=list_hooks, create_repository_hook=create_hook)
    repo = _repo()
    asyncio.run(webhook_manager.ensure_webhook(FakeSession(), repo, "tok"))

    assert repo.webhook["hook_id"] == 42
    assert created["url"] == CALLBACK
    assert created["secret"] == "s3cret"  # our receiver's secret is written to the hook
    assert set(created["events"]) == {"push", "pull_request"}
    assert repo.webhook["last_error"] is None


def test_ensure_detects_existing_hook_without_recreating(configured, monkeypatch):
    calls = {"create": 0, "update": 0}

    async def list_hooks(token, full):
        return [{"id": 7, "active": True, "events": ["push", "pull_request"], "config": {"url": CALLBACK}}]

    async def create_hook(*a, **k):
        calls["create"] += 1

    async def update_hook(*a, **k):
        calls["update"] += 1

    _patch_github(monkeypatch, list_repository_hooks=list_hooks, create_repository_hook=create_hook, update_repository_hook=update_hook)
    repo = _repo()
    asyncio.run(webhook_manager.ensure_webhook(FakeSession(), repo, "tok"))

    assert repo.webhook["hook_id"] == 7
    assert calls == {"create": 0, "update": 0}  # already correct -> no writes


def test_ensure_updates_hook_when_events_drift(configured, monkeypatch):
    async def list_hooks(token, full):
        return [{"id": 7, "active": True, "events": ["push"], "config": {"url": CALLBACK}}]  # missing pull_request

    async def update_hook(token, full, hook_id, url, secret, events, active=True):
        return {"id": hook_id, "active": True, "events": events, "config": {"url": url}}

    _patch_github(monkeypatch, list_repository_hooks=list_hooks, update_repository_hook=update_hook)
    repo = _repo()
    asyncio.run(webhook_manager.ensure_webhook(FakeSession(), repo, "tok"))

    assert set(repo.webhook["events"]) == {"push", "pull_request"}


def test_ensure_without_callback_url_records_error_and_does_not_raise(monkeypatch):
    monkeypatch.setattr(
        webhook_manager, "get_settings",
        lambda: SimpleNamespace(github_webhook_url=None, gitlab_webhook_url=None, github_app_webhook_secret=None),
    )
    repo = _repo()
    asyncio.run(webhook_manager.ensure_webhook(FakeSession(), repo, "tok"))
    assert repo.webhook["hook_id"] is None
    assert "callback URL" in repo.webhook["last_error"]


def test_ensure_records_missing_scope_error_without_raising(configured, monkeypatch):
    async def list_hooks(token, full):
        raise GitHubOAuthError("GitHub denied this request — the token likely lacks the 'admin:repo_hook' scope")

    _patch_github(monkeypatch, list_repository_hooks=list_hooks)
    repo = _repo()
    asyncio.run(webhook_manager.ensure_webhook(FakeSession(), repo, "tok"))
    assert "admin:repo_hook" in repo.webhook["last_error"]


# -- delete ----------------------------------------------------------------

def test_delete_removes_stored_hook(configured, monkeypatch):
    deleted = {}

    async def delete_hook(token, full, hook_id):
        deleted["id"] = hook_id

    _patch_github(monkeypatch, delete_repository_hook=delete_hook)
    repo = _repo(webhook={"hook_id": 99})
    asyncio.run(webhook_manager.delete_webhook(repo, "tok"))
    assert deleted["id"] == 99


def test_delete_is_silent_when_provider_fails(configured, monkeypatch):
    async def delete_hook(token, full, hook_id):
        raise GitHubOAuthError("boom")

    _patch_github(monkeypatch, delete_repository_hook=delete_hook)
    # Must not raise — detach has to proceed regardless.
    asyncio.run(webhook_manager.delete_webhook(_repo(webhook={"hook_id": 1}), "tok"))


# -- status classification -------------------------------------------------

def _deliveries(*codes_statuses):
    return [{"status_code": c, "status": s, "delivered_at": f"2026-07-21T0{i}:00:00Z"} for i, (c, s) in enumerate(codes_statuses)]


def test_classify_healthy_on_2xx():
    status, msg, *_ = webhook_manager._classify(_deliveries((200, "OK")), secret_set=True)
    assert status == "healthy"


def test_classify_invalid_secret_on_401():
    status, msg, *rest = webhook_manager._classify(_deliveries((401, "Invalid HTTP Response: 401")), secret_set=True)
    assert status == "invalid_secret"


def test_classify_unreachable_on_connection_failure():
    status, *_ = webhook_manager._classify(_deliveries((0, "failed to connect")), secret_set=True)
    assert status == "unreachable"


def test_classify_no_deliveries():
    status, *_ = webhook_manager._classify([], secret_set=True)
    assert status == "no_deliveries"


def test_classify_reports_last_success_and_failure_separately():
    # Newest first: a failure now, but a success earlier.
    status, msg, last_at, last_success_at, last_failure_at, reason = webhook_manager._classify(
        _deliveries((500, "Internal Server Error"), (200, "OK")), secret_set=True
    )
    assert status == "unreachable"
    assert last_success_at is not None
    assert last_failure_at is not None


def test_status_is_resilient_to_provider_errors(configured, monkeypatch):
    async def list_hooks(token, full):
        raise GitHubOAuthError("rate limited")

    _patch_github(monkeypatch, list_repository_hooks=list_hooks)
    result = asyncio.run(webhook_manager.webhook_status(_repo(), "tok"))
    assert result.status == "error"
    assert "rate limited" in result.message


# -- triggers --------------------------------------------------------------

def test_events_for_triggers_maps_merge_to_pull_request():
    assert webhook_manager.events_for_triggers(["push"]) == ["push"]
    assert webhook_manager.events_for_triggers(["merge"]) == ["pull_request"]
    assert set(webhook_manager.events_for_triggers(["push", "pull_request"])) == {"push", "pull_request"}


def test_normalise_triggers_drops_unknown_and_never_empties():
    assert webhook_manager.normalise_triggers(["push", "nonsense"]) == ["push"]
    assert webhook_manager.normalise_triggers([]) == ["push", "pull_request"]


def test_push_only_triggers_ignore_pull_requests():
    match = webhook_manager.delivery_matches_triggers
    assert match(["push"], "push", {}) is True
    assert match(["push"], "pull_request", {"action": "opened"}) is False


def test_pull_request_trigger_runs_on_every_pr_but_merge_trigger_only_on_merge():
    match = webhook_manager.delivery_matches_triggers
    opened = {"action": "opened", "pull_request": {"merged": False}}
    merged = {"action": "closed", "pull_request": {"merged": True}}
    closed_unmerged = {"action": "closed", "pull_request": {"merged": False}}

    # "pull_request" fires on any PR activity, including a merge.
    assert match(["pull_request"], "pull_request", opened) is True
    assert match(["pull_request"], "pull_request", merged) is True

    # "merge" fires only when the PR actually merged.
    assert match(["merge"], "pull_request", opened) is False
    assert match(["merge"], "pull_request", merged) is True
    assert match(["merge"], "pull_request", closed_unmerged) is False


def test_gitlab_merge_request_merged_matches_merge_trigger():
    match = webhook_manager.delivery_matches_triggers
    merged = {"object_attributes": {"action": "merge", "state": "merged"}}
    assert match(["merge"], "merge_request", merged) is True


def test_ensure_respects_chosen_triggers(configured, monkeypatch):
    created = {}

    async def list_hooks(token, full):
        return []

    async def create_hook(token, full, url, secret, events):
        created["events"] = events
        return {"id": 5, "active": True, "events": events, "config": {"url": url}}

    _patch_github(monkeypatch, list_repository_hooks=list_hooks, create_repository_hook=create_hook)
    repo = _repo()
    # Choosing only "push" must subscribe the hook to push alone.
    asyncio.run(webhook_manager.ensure_webhook(FakeSession(), repo, "tok", ["push"]))
    assert created["events"] == ["push"]
    assert repo.webhook["triggers"] == ["push"]
