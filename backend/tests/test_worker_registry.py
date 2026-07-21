"""Worker liveness derivation and supervisor helpers (pure, no DB)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from app.cli.worker import build_worker_env, worker_names
from app.services import worker_registry


def _row(status, seconds_ago):
    beat = None if seconds_ago is None else datetime.now(timezone.utc) - timedelta(seconds=seconds_ago)
    return SimpleNamespace(status=status, last_heartbeat_at=beat)


def test_liveness_alive_within_threshold():
    assert worker_registry.liveness(_row("running", 2)) == "alive"


def test_liveness_stale_when_heartbeat_is_old():
    assert worker_registry.liveness(_row("running", worker_registry.LIVENESS_THRESHOLD_SECONDS + 5)) == "stale"


def test_liveness_stopped_overrides_freshness():
    # A cleanly stopped worker is "stopped" even if it beat a second ago.
    assert worker_registry.liveness(_row("stopped", 1)) == "stopped"


def test_liveness_stale_when_never_beat():
    assert worker_registry.liveness(_row("running", None)) == "stale"


def test_worker_names_are_stable_and_one_indexed():
    assert worker_names("qa-worker", 3) == ["qa-worker-1", "qa-worker-2", "qa-worker-3"]
    assert worker_names("qa-worker", 0) == ["qa-worker-1"]  # never zero workers


def test_build_worker_env_sets_id_and_pythonpath():
    env = build_worker_env("qa-worker-2")
    assert env["QAUTOAI_WORKER_ID"] == "qa-worker-2"
    assert "backend" in env["PYTHONPATH"]
