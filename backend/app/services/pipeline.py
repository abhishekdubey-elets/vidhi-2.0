"""
Resumable pipeline runner.

Decomposes a repository event into named steps that are recorded individually,
so a run can be inspected while in flight, resumed after a crash, and cancelled
between stages.

Persistence is behind the `StepRecorder` protocol rather than reaching for a
database session directly. That keeps the control flow unit-testable without
Postgres, and lets the same runner drive both the webhook worker and a manual
re-run from the API.

Design rules the runner enforces:

* A step that already succeeded is never re-run — that is what makes resume safe
  when a step has side effects like cloning or posting a PR comment.
* A failed step aborts the remaining sequence unless it is marked `optional`.
  Continuing past a failed clone would produce a green run over an empty
  directory, which is worse than a visible failure.
* `cleanup` steps always run, including after a failure, so a sandbox or
  temporary checkout is never leaked by an early abort.
"""

from __future__ import annotations

import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Any, Protocol

# Terminal states a step can land in.
COMPLETED = "completed"
FAILED = "failed"
SKIPPED = "skipped"
RUNNING = "running"
PENDING = "pending"
CANCELLED = "cancelled"


class StepCancelled(Exception):
    """Raised by a handler, or the runner, to stop the pipeline without failing it."""


@dataclass
class PipelineContext:
    """
    Mutable state threaded through the run.

    `data` is the hand-off between steps: a step writes what the next one needs
    (clone path, analysis output, selected tests) and the runner never inspects
    it. Keeping it a plain dict avoids a rigid schema while the stage list is
    still evolving.
    """

    plan_id: Any = None
    data: dict[str, Any] = field(default_factory=dict)
    logs: list[tuple[str, str]] = field(default_factory=list)

    def log(self, message: str, level: str = "info") -> None:
        self.logs.append((level, message))

    def get(self, key: str, default: Any = None) -> Any:
        return self.data.get(key, default)

    def set(self, key: str, value: Any) -> None:
        self.data[key] = value


StepHandler = Callable[[PipelineContext], Awaitable[dict | None]]


@dataclass
class PipelineStep:
    name: str
    handler: StepHandler
    #: A failure here is recorded but does not abort the run.
    optional: bool = False
    #: Always runs, including after an earlier failure (teardown).
    cleanup: bool = False


class StepRecorder(Protocol):
    """Persistence boundary. The database-backed implementation lives in the worker."""

    async def completed_steps(self, plan_id: Any) -> set[str]:
        """Names of steps already finished successfully, for resume."""

    async def start_step(self, plan_id: Any, name: str, sequence: int) -> Any:
        """Mark a step running; returns an identifier passed back on finish."""

    async def finish_step(
        self,
        step_ref: Any,
        status: str,
        duration_ms: int,
        output: dict | None = None,
        error: str | None = None,
    ) -> None: ...

    async def is_cancelled(self, plan_id: Any) -> bool:
        """Checked between steps so a long run can be stopped cleanly."""


@dataclass
class PipelineResult:
    status: str
    completed: list[str]
    failed: str | None
    skipped: list[str]
    error: str | None
    duration_ms: int
    steps: dict[str, dict]

    @property
    def succeeded(self) -> bool:
        return self.status == COMPLETED


class InMemoryRecorder:
    """Recorder for tests and dry runs. Mirrors the database implementation."""

    def __init__(self, already_completed: set[str] | None = None, cancel_after: int | None = None):
        self.records: dict[str, dict] = {}
        self.order: list[str] = []
        self._completed = already_completed or set()
        self._cancel_after = cancel_after
        self._checks = 0

    async def completed_steps(self, plan_id: Any) -> set[str]:
        return set(self._completed)

    async def start_step(self, plan_id: Any, name: str, sequence: int) -> Any:
        self.records[name] = {"name": name, "sequence": sequence, "status": RUNNING}
        self.order.append(name)
        return name

    async def finish_step(self, step_ref, status, duration_ms, output=None, error=None) -> None:
        self.records[step_ref].update(
            {"status": status, "duration_ms": duration_ms, "output": output or {}, "error": error}
        )
        if status == COMPLETED:
            self._completed.add(step_ref)

    async def is_cancelled(self, plan_id: Any) -> bool:
        self._checks += 1
        return self._cancel_after is not None and self._checks > self._cancel_after


async def run_pipeline(
    steps: list[PipelineStep],
    context: PipelineContext,
    recorder: StepRecorder,
) -> PipelineResult:
    """
    Execute `steps` in order, recording each one.

    Returns rather than raises: a pipeline failure is an outcome to be stored and
    reported on a pull request, not an exception for the worker loop to handle.
    """
    started = time.monotonic()
    already_done = await recorder.completed_steps(context.plan_id)

    completed: list[str] = []
    skipped: list[str] = []
    failed_step: str | None = None
    error: str | None = None
    cancelled = False

    for sequence, step in enumerate(steps):
        is_teardown = step.cleanup

        # Resume: a successful step is never repeated, because handlers have
        # side effects (clones, comments) that must not happen twice.
        if step.name in already_done:
            skipped.append(step.name)
            continue

        # Once the run has failed or been cancelled, only teardown proceeds.
        if (failed_step or cancelled) and not is_teardown:
            skipped.append(step.name)
            continue

        if not is_teardown and not failed_step and await recorder.is_cancelled(context.plan_id):
            cancelled = True
            skipped.append(step.name)
            continue

        step_ref = await recorder.start_step(context.plan_id, step.name, sequence)
        step_started = time.monotonic()

        try:
            output = await step.handler(context)
            duration = int((time.monotonic() - step_started) * 1000)
            await recorder.finish_step(step_ref, COMPLETED, duration, output or {})
            completed.append(step.name)
        except StepCancelled as exc:
            duration = int((time.monotonic() - step_started) * 1000)
            await recorder.finish_step(step_ref, CANCELLED, duration, None, str(exc))
            cancelled = True
        except Exception as exc:  # noqa: BLE001 - any handler failure is a pipeline outcome
            duration = int((time.monotonic() - step_started) * 1000)
            message = f"{type(exc).__name__}: {exc}"[:4000]
            await recorder.finish_step(step_ref, FAILED, duration, None, message)
            context.log(f"step '{step.name}' failed: {message}", level="error")
            if step.optional:
                # Recorded as failed, but the run continues.
                continue
            failed_step = step.name
            error = message

    if cancelled:
        status = CANCELLED
    elif failed_step:
        status = FAILED
    else:
        status = COMPLETED

    return PipelineResult(
        status=status,
        completed=completed,
        failed=failed_step,
        skipped=skipped,
        error=error,
        duration_ms=int((time.monotonic() - started) * 1000),
        steps=getattr(recorder, "records", {}),
    )
