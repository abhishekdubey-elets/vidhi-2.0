from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from app.services.execution_timeline import (
    LOG,
    SANDBOX,
    STEP,
    build_timeline,
    summarise_timeline,
)

BASE = datetime(2026, 7, 20, 12, 0, tzinfo=timezone.utc)


def at(seconds: int) -> datetime:
    return BASE + timedelta(seconds=seconds)


def step(name, sequence, status="completed", started=0, finished=1, duration=1000, output=None, error=None):
    return SimpleNamespace(
        name=name,
        sequence=sequence,
        status=status,
        started_at=at(started),
        finished_at=at(finished),
        duration_ms=duration,
        output=output or {},
        error_message=error,
        created_at=at(started),
    )


def sandbox(runtime="docker", status="completed", started=2, finished=5, cleaned=5, image="img", container="c1", error=None):
    return SimpleNamespace(
        runtime=runtime,
        status=status,
        started_at=at(started),
        finished_at=at(finished),
        cleaned_up_at=at(cleaned) if cleaned is not None else None,
        image=image,
        external_id=container,
        error_message=error,
    )


def log(message, created=3, level="info"):
    return SimpleNamespace(message=message, level=level, created_at=at(created))


def test_entries_are_merged_in_chronological_order():
    entries = build_timeline(
        steps=[step("clone", 0, started=0), step("execute", 1, started=4)],
        sandbox_sessions=[sandbox(started=2)],
        logs=[log("cloning", created=1)],
    )

    assert [entry.name for entry in entries] == ["clone", "log", "sandbox:docker", "execute"]


def test_steps_sharing_a_timestamp_keep_their_declared_order():
    """Timestamps alone are not enough; sequence breaks the tie deterministically."""
    entries = build_timeline(
        steps=[step("third", 2, started=0), step("first", 0, started=0), step("second", 1, started=0)]
    )

    assert [entry.name for entry in entries] == ["first", "second", "third"]


def test_sandbox_entry_carries_runtime_image_and_container():
    entries = build_timeline(sandbox_sessions=[sandbox(image="playwright:v1", container="abc123")])
    detail = entries[0].detail

    assert entries[0].kind == SANDBOX
    assert detail["runtime"] == "docker"
    assert detail["image"] == "playwright:v1"
    assert detail["container"] == "abc123"
    assert detail["cleaned_up"] is True
    assert detail["leaked"] is False


def test_finished_sandbox_that_was_never_torn_down_is_flagged_as_leaked():
    """An environment nobody cleaned up is exactly what this view must surface."""
    entries = build_timeline(sandbox_sessions=[sandbox(status="failed", cleaned=None)])

    assert entries[0].detail["leaked"] is True
    assert entries[0].level == "error"


def test_running_sandbox_is_not_treated_as_leaked():
    entries = build_timeline(sandbox_sessions=[sandbox(status="running", cleaned=None)])

    assert entries[0].detail["leaked"] is False


def test_refused_run_appears_on_the_timeline_with_its_reason():
    """A fail-closed refusal must be visible, not an absence of entries."""
    entries = build_timeline(
        sandbox_sessions=[
            sandbox(runtime="unavailable", status="refused", error="Docker is not available", container=None)
        ]
    )

    assert entries[0].name == "sandbox:unavailable"
    assert entries[0].level == "error"
    assert "Docker is not available" in entries[0].message


def test_failed_step_is_marked_as_an_error_with_its_message():
    entries = build_timeline(steps=[step("execute", 0, status="failed", error="clone blew up")])

    assert entries[0].level == "error"
    assert entries[0].message == "clone blew up"


def test_large_analysis_blob_is_not_copied_into_the_timeline():
    """The stored output exists for resume; a timeline entry must stay small."""
    entries = build_timeline(
        steps=[step("analyze", 0, output={"output": {"routes": ["x"] * 500}, "counts": {"routes_detected": 500}})]
    )

    assert "output" not in entries[0].detail
    assert entries[0].detail["counts"] == {"routes_detected": 500}


def test_logs_can_be_excluded_for_a_compact_view():
    entries = build_timeline(steps=[step("clone", 0)], logs=[log("noise")], include_logs=False)

    assert all(entry.kind != LOG for entry in entries)


def test_entries_without_a_timestamp_sort_last_rather_than_first():
    undated = step("unknown", 9)
    undated.started_at = None
    undated.created_at = None

    entries = build_timeline(steps=[undated, step("clone", 0, started=1)])

    assert [entry.name for entry in entries] == ["clone", "unknown"]


def test_naive_timestamps_do_not_break_ordering():
    """Mixing naive and aware datetimes raises on comparison if not normalised."""
    naive = step("naive", 0)
    naive.started_at = datetime(2026, 7, 20, 11, 0)  # no tzinfo

    entries = build_timeline(steps=[naive, step("later", 1, started=60)])

    assert [entry.name for entry in entries] == ["naive", "later"]


def test_summary_reports_progress_failures_and_isolation():
    entries = build_timeline(
        steps=[
            step("clone", 0, started=0),
            step("execute", 1, status="failed", started=1, error="boom", duration=2000),
        ],
        sandbox_sessions=[sandbox(started=2)],
    )
    summary = summarise_timeline(entries)

    assert summary["steps"] == 2
    assert summary["steps_completed"] == 1
    assert summary["steps_failed"] == 1
    assert summary["failed_step"] == "execute"
    assert summary["sandboxes"] == 1
    assert summary["isolated"] is True
    assert summary["leaked_sandboxes"] == 0
    assert summary["total_step_ms"] == 3000
    assert summary["errors"] >= 1


def test_summary_reports_a_host_run_as_not_isolated():
    entries = build_timeline(sandbox_sessions=[sandbox(runtime="none", image=None, container=None)])

    assert summarise_timeline(entries)["isolated"] is False


def test_summary_counts_leaked_sandboxes():
    entries = build_timeline(
        sandbox_sessions=[sandbox(status="completed", cleaned=None), sandbox(status="completed", cleaned=5)]
    )

    assert summarise_timeline(entries)["leaked_sandboxes"] == 1


def test_empty_plan_produces_an_empty_timeline():
    entries = build_timeline()

    assert entries == []
    assert summarise_timeline(entries)["entries"] == 0


def test_entry_serialises_with_iso_timestamps():
    payload = build_timeline(steps=[step("clone", 0)])[0].to_dict()

    assert payload["at"].startswith("2026-07-20T12:00")
    assert payload["kind"] == STEP
