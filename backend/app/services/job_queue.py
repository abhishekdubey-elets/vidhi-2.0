"""
Durable job queue backed by `worker_jobs`.

Complements the existing Redis queue rather than replacing it: Redis stays the
low-latency wake-up signal, while this table is the source of truth for what
work exists, how many times it has been attempted, and whether it was cancelled.
A dropped Redis message therefore loses a notification, not the job.

Guarantees:

* **Idempotent enqueue.** `idempotency_key` is unique, so a provider redelivering
  the same webhook cannot create a second job. The existing row is returned.
* **Exclusive claim.** Claiming uses `FOR UPDATE SKIP LOCKED`, so multiple worker
  processes can poll the same table without handing the same job to two of them.
* **Bounded retries with backoff.** A failure reschedules until `max_attempts`,
  after which the job is terminal and visible as `failed` rather than retried
  forever.
* **Cancellation.** A queued job can be cancelled before it is claimed; a running
  one is marked and the pipeline checks between steps.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import WorkerJob

QUEUED = "queued"
RUNNING = "running"
COMPLETED = "completed"
FAILED = "failed"
CANCELLED = "cancelled"

#: Retry delay per attempt. Index is the attempt number just completed.
BACKOFF_SECONDS = (30, 120, 600)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def backoff_for(attempt: int) -> timedelta:
    """Delay before retrying after `attempt` failures. Caps at the last entry."""
    index = min(max(attempt - 1, 0), len(BACKOFF_SECONDS) - 1)
    return timedelta(seconds=BACKOFF_SECONDS[index])


async def enqueue(
    session: AsyncSession,
    *,
    kind: str,
    idempotency_key: str,
    payload: dict[str, Any] | None = None,
    plan_id: UUID | None = None,
    max_attempts: int = 3,
) -> tuple[WorkerJob, bool]:
    """
    Enqueue work, or return the existing job for this key.

    Returns `(job, created)`. Callers use `created` to avoid re-notifying Redis
    for a duplicate delivery.
    """
    existing = await session.scalar(select(WorkerJob).where(WorkerJob.idempotency_key == idempotency_key))
    if existing is not None:
        return existing, False

    job = WorkerJob(
        kind=kind,
        idempotency_key=idempotency_key,
        payload=payload or {},
        plan_id=plan_id,
        status=QUEUED,
        max_attempts=max_attempts,
        available_at=_now(),
    )
    session.add(job)
    try:
        await session.flush()
    except IntegrityError:
        # Another worker inserted the same key between the select and the flush.
        await session.rollback()
        duplicate = await session.scalar(select(WorkerJob).where(WorkerJob.idempotency_key == idempotency_key))
        if duplicate is None:
            raise
        return duplicate, False
    return job, True


async def claim(session: AsyncSession, *, worker_id: str, kinds: list[str] | None = None) -> WorkerJob | None:
    """
    Take exclusive ownership of the oldest due job.

    `SKIP LOCKED` means a second worker polling concurrently walks past a row
    another worker already holds instead of blocking on it.
    """
    query = (
        select(WorkerJob)
        .where(
            WorkerJob.status == QUEUED,
            WorkerJob.cancelled_at.is_(None),
            (WorkerJob.available_at.is_(None)) | (WorkerJob.available_at <= _now()),
        )
        .order_by(WorkerJob.available_at.asc().nullsfirst(), WorkerJob.created_at.asc())
        .limit(1)
        .with_for_update(skip_locked=True)
    )
    if kinds:
        query = query.where(WorkerJob.kind.in_(kinds))

    job = await session.scalar(query)
    if job is None:
        return None

    job.status = RUNNING
    job.attempts += 1
    job.locked_at = _now()
    job.locked_by = worker_id
    await session.flush()
    return job


async def complete(session: AsyncSession, job: WorkerJob) -> None:
    job.status = COMPLETED
    job.locked_at = None
    job.locked_by = None
    job.error_message = None
    await session.flush()


async def fail(session: AsyncSession, job: WorkerJob, error: str) -> bool:
    """
    Record a failure. Returns True when the job was rescheduled for retry.

    Exhausting `max_attempts` leaves the job `failed` rather than retrying
    forever — a permanently broken repository should surface, not spin.
    """
    job.error_message = error[:4000]
    job.locked_at = None
    job.locked_by = None

    if job.attempts >= job.max_attempts:
        job.status = FAILED
        await session.flush()
        return False

    job.status = QUEUED
    job.available_at = _now() + backoff_for(job.attempts)
    await session.flush()
    return True


async def cancel(session: AsyncSession, job_id: UUID) -> WorkerJob | None:
    """
    Cancel a job. A queued job never runs; a running one is marked so the
    pipeline stops at its next step boundary.
    """
    job = await session.scalar(select(WorkerJob).where(WorkerJob.id == job_id))
    if job is None or job.status in {COMPLETED, FAILED, CANCELLED}:
        return job

    job.cancelled_at = _now()
    if job.status == QUEUED:
        job.status = CANCELLED
    await session.flush()
    return job


async def is_cancelled(session: AsyncSession, job_id: UUID) -> bool:
    cancelled_at = await session.scalar(select(WorkerJob.cancelled_at).where(WorkerJob.id == job_id))
    return cancelled_at is not None


async def release_stale(session: AsyncSession, *, older_than_seconds: int = 900) -> int:
    """
    Requeue jobs whose worker died mid-run.

    A crashed process leaves a row `running` with nothing to finish it; without
    this sweep that work is stuck forever.
    """
    cutoff = _now() - timedelta(seconds=older_than_seconds)
    stale = (
        await session.scalars(
            select(WorkerJob).where(
                WorkerJob.status == RUNNING,
                WorkerJob.locked_at.is_not(None),
                WorkerJob.locked_at < cutoff,
            )
        )
    ).all()

    for job in stale:
        job.locked_at = None
        job.locked_by = None
        if job.attempts >= job.max_attempts:
            job.status = FAILED
            job.error_message = "Worker did not report completion before the lock expired."
        else:
            job.status = QUEUED
            job.available_at = _now()

    if stale:
        await session.flush()
    return len(stale)
