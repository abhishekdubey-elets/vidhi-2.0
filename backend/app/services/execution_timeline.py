"""
Merged view of one execution plan.

Steps, logs and sandbox sessions are stored separately because they are written
by different transactions at different times. Reading them back as three
disconnected lists pushes the correlation work onto every consumer, so this
module merges them into one ordered timeline.

Pure functions over already-fetched rows: no database access, so the ordering
and correlation rules are unit-testable, and the same builder serves the API,
the worker's own logging and any future export.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from typing import Any

#: Entry kinds, in the order they are layered onto the timeline.
STEP = "step"
SANDBOX = "sandbox"
LOG = "log"


def _as_datetime(value: Any) -> datetime | None:
    if isinstance(value, datetime):
        # Naive timestamps sort inconsistently against aware ones; normalise.
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    return None


def _sort_key(entry: TimelineEntry) -> tuple:
    """
    Order by time, then by the step's own sequence.

    Timestamps alone are not enough: two steps can finish inside the same
    millisecond, and several rows share a `created_at` when they are committed
    together. `sequence` keeps those deterministic instead of arbitrary.
    """
    at = entry.at
    return (
        at is None,  # entries without a timestamp sort last, not first
        at or datetime.max.replace(tzinfo=timezone.utc),
        entry.sequence if entry.sequence is not None else 0,
    )


@dataclass
class TimelineEntry:
    kind: str
    name: str
    status: str | None = None
    at: datetime | None = None
    finished_at: datetime | None = None
    duration_ms: int | None = None
    sequence: int | None = None
    message: str | None = None
    level: str | None = None
    detail: dict = field(default_factory=dict)

    def to_dict(self) -> dict:
        payload = asdict(self)
        payload["at"] = self.at.isoformat() if self.at else None
        payload["finished_at"] = self.finished_at.isoformat() if self.finished_at else None
        return payload


def build_timeline(
    *,
    steps: list[Any] | None = None,
    sandbox_sessions: list[Any] | None = None,
    logs: list[Any] | None = None,
    include_logs: bool = True,
) -> list[TimelineEntry]:
    """
    Merge a plan's records into one chronological timeline.

    Accepts ORM rows or any objects exposing the same attributes, so callers can
    pass query results directly without an intermediate mapping layer.
    """
    entries: list[TimelineEntry] = []

    for step in steps or []:
        entries.append(
            TimelineEntry(
                kind=STEP,
                name=getattr(step, "name", "step"),
                status=getattr(step, "status", None),
                at=_as_datetime(getattr(step, "started_at", None)) or _as_datetime(getattr(step, "created_at", None)),
                finished_at=_as_datetime(getattr(step, "finished_at", None)),
                duration_ms=getattr(step, "duration_ms", None),
                sequence=getattr(step, "sequence", None),
                message=getattr(step, "error_message", None),
                level="error" if getattr(step, "status", None) == "failed" else None,
                detail=_step_detail(step),
            )
        )

    for record in sandbox_sessions or []:
        status = getattr(record, "status", None)
        cleaned_up = _as_datetime(getattr(record, "cleaned_up_at", None))
        entries.append(
            TimelineEntry(
                kind=SANDBOX,
                name=f"sandbox:{getattr(record, 'runtime', 'unknown')}",
                status=status,
                at=_as_datetime(getattr(record, "started_at", None)),
                finished_at=_as_datetime(getattr(record, "finished_at", None)),
                message=getattr(record, "error_message", None),
                level="error" if status in {"failed", "refused", "timed_out"} else None,
                detail={
                    "runtime": getattr(record, "runtime", None),
                    "image": getattr(record, "image", None),
                    "container": getattr(record, "external_id", None),
                    "cleaned_up": cleaned_up is not None,
                    # A finished sandbox that was never torn down is a leaked
                    # environment, and the timeline is where that should surface.
                    "leaked": _is_leaked(status, cleaned_up),
                },
            )
        )

    if include_logs:
        for entry in logs or []:
            entries.append(
                TimelineEntry(
                    kind=LOG,
                    name="log",
                    at=_as_datetime(getattr(entry, "created_at", None)),
                    message=getattr(entry, "message", None),
                    level=getattr(entry, "level", "info"),
                )
            )

    entries.sort(key=_sort_key)
    return entries


def _step_detail(step: Any) -> dict:
    output = getattr(step, "output", None) or {}
    if not isinstance(output, dict):
        return {}
    # The full analysis blob is stored on the step for resume, but it is far too
    # large for a timeline entry; surface only the summary keys.
    return {key: value for key, value in output.items() if key != "output"}


def _is_leaked(status: str | None, cleaned_up_at: datetime | None) -> bool:
    terminal = {"completed", "failed", "timed_out", "refused"}
    return status in terminal and cleaned_up_at is None


def summarise_timeline(entries: list[TimelineEntry]) -> dict:
    """Headline counts for a plan, derived from the merged timeline."""
    steps = [entry for entry in entries if entry.kind == STEP]
    sandboxes = [entry for entry in entries if entry.kind == SANDBOX]

    durations = [entry.duration_ms for entry in steps if entry.duration_ms is not None]
    failed = [entry for entry in steps if entry.status == "failed"]

    return {
        "entries": len(entries),
        "steps": len(steps),
        "steps_completed": sum(1 for entry in steps if entry.status == "completed"),
        "steps_failed": len(failed),
        "failed_step": failed[0].name if failed else None,
        "sandboxes": len(sandboxes),
        "leaked_sandboxes": sum(1 for entry in sandboxes if entry.detail.get("leaked")),
        "isolated": any(entry.detail.get("runtime") == "docker" for entry in sandboxes),
        "total_step_ms": sum(durations),
        "errors": sum(1 for entry in entries if entry.level == "error"),
    }
