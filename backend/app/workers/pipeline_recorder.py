"""
Database-backed `StepRecorder` for the pipeline runner.

Uses its own short-lived sessions, deliberately. Step progress must be visible
while the run is still in flight — that is what makes a live timeline and log
tail possible — so it cannot share the business transaction, which stays open
until the analysis and execution are persisted together.

The separation also means a rolled-back business transaction still leaves an
accurate record of which step failed and why.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import select

from app.db.models import ExecutionLog, ExecutionStep
from app.db.session import SessionLocal
from app.services.pipeline import COMPLETED


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _jsonable(value: Any) -> Any:
    """
    Coerce step output to something JSONB accepts.

    Handlers hand back whatever is convenient — Paths, UUIDs, ORM objects — and
    a serialisation error here would fail a step that actually succeeded.
    """
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    if isinstance(value, dict):
        return {str(k): _jsonable(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, set)):
        return [_jsonable(v) for v in value]
    return str(value)


class DatabaseStepRecorder:
    """Persists steps and logs for one execution plan."""

    def __init__(self, plan_id: UUID, session_factory=SessionLocal):
        self.plan_id = plan_id
        self._session_factory = session_factory

    async def completed_outputs(self, plan_id: Any) -> dict[str, dict]:
        """Stored output of each previously successful step, for rehydration."""
        async with self._session_factory() as session:
            rows = await session.execute(
                select(ExecutionStep.name, ExecutionStep.output).where(
                    ExecutionStep.plan_id == self.plan_id,
                    ExecutionStep.status == COMPLETED,
                )
            )
            return {name: (output or {}) for name, output in rows.all()}

    async def start_step(self, plan_id: Any, name: str, sequence: int) -> Any:
        async with self._session_factory() as session:
            existing = await session.scalar(
                select(ExecutionStep).where(
                    ExecutionStep.plan_id == self.plan_id,
                    ExecutionStep.sequence == sequence,
                )
            )
            if existing is None:
                existing = ExecutionStep(
                    plan_id=self.plan_id,
                    name=name,
                    sequence=sequence,
                    status="running",
                    attempt=1,
                    started_at=_now(),
                )
                session.add(existing)
            else:
                # Re-running the same sequence is a retry, not a new step.
                existing.status = "running"
                existing.attempt += 1
                existing.started_at = _now()
                existing.error_message = None
            await session.commit()
            return existing.id

    async def finish_step(
        self,
        step_ref: Any,
        status: str,
        duration_ms: int,
        output: dict | None = None,
        error: str | None = None,
    ) -> None:
        async with self._session_factory() as session:
            step = await session.scalar(select(ExecutionStep).where(ExecutionStep.id == step_ref))
            if step is None:
                return
            step.status = status
            step.duration_ms = duration_ms
            step.finished_at = _now()
            step.output = _jsonable(output or {})
            step.error_message = error[:4000] if error else None
            await session.commit()

    async def is_cancelled(self, plan_id: Any) -> bool:
        """
        Cancellation is signalled on the owning job, checked between steps.

        Imported lazily to keep this module usable without the queue.
        """
        from app.db.models import WorkerJob

        async with self._session_factory() as session:
            cancelled_at = await session.scalar(
                select(WorkerJob.cancelled_at).where(WorkerJob.plan_id == self.plan_id)
            )
            return cancelled_at is not None

    async def log(self, message: str, level: str = "info", step_id: UUID | None = None, context: dict | None = None) -> None:
        async with self._session_factory() as session:
            session.add(
                ExecutionLog(
                    plan_id=self.plan_id,
                    step_id=step_id,
                    level=level,
                    message=message[:8000],
                    context=_jsonable(context or {}),
                )
            )
            await session.commit()

    async def flush_logs(self, entries: list[tuple[str, str]]) -> None:
        """Persist log lines buffered on the pipeline context."""
        if not entries:
            return
        async with self._session_factory() as session:
            for level, message in entries:
                session.add(
                    ExecutionLog(plan_id=self.plan_id, level=level, message=message[:8000], context={})
                )
            await session.commit()


class SandboxSessionRecorder:
    """
    Records the lifecycle of one isolated environment against a plan.

    Written from its own session for the same reason as steps: a sandbox that is
    still running should be visible on the timeline, and a container that leaked
    should stay visible after the business transaction rolls back. `cleaned_up_at`
    is the field that makes a leak detectable — a terminal session without it is
    an environment nobody tore down.
    """

    def __init__(self, plan_id: UUID, session_factory=SessionLocal):
        self.plan_id = plan_id
        self._session_factory = session_factory

    async def start(self, runtime: str, image: str | None = None) -> UUID | None:
        from app.db.models import SandboxSession

        async with self._session_factory() as session:
            record = SandboxSession(
                plan_id=self.plan_id,
                runtime=runtime,
                image=image,
                status="running",
                started_at=_now(),
            )
            session.add(record)
            await session.commit()
            return record.id

    async def finish(
        self,
        session_id: UUID | None,
        *,
        status: str,
        external_id: str | None = None,
        error: str | None = None,
        cleaned_up: bool = True,
    ) -> None:
        if session_id is None:
            return
        from app.db.models import SandboxSession

        async with self._session_factory() as session:
            record = await session.get(SandboxSession, session_id)
            if record is None:
                return
            record.status = status
            record.finished_at = _now()
            record.external_id = external_id
            record.error_message = error[:4000] if error else None
            # Docker's `--rm` removes the container on normal exit; a timeout is
            # torn down explicitly. Either way the teardown is asserted here, not
            # assumed, so an unset value flags a real leak.
            if cleaned_up:
                record.cleaned_up_at = _now()
            await session.commit()

    async def record_unavailable(self, reason: str) -> None:
        """A run refused because isolation was required but absent still belongs on the timeline."""
        from app.db.models import SandboxSession

        async with self._session_factory() as session:
            session.add(
                SandboxSession(
                    plan_id=self.plan_id,
                    runtime="unavailable",
                    status="refused",
                    started_at=_now(),
                    finished_at=_now(),
                    cleaned_up_at=_now(),
                    error_message=reason[:4000],
                )
            )
            await session.commit()
