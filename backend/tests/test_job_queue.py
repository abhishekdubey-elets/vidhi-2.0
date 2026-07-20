"""
Job queue tests.

These run against a real PostgreSQL database because the guarantees under test
are SQL-level: `FOR UPDATE SKIP LOCKED` and a unique constraint cannot be
verified against an in-memory fake. The whole module skips when no database is
reachable, so it never fails a checkout that has not provisioned one.
"""

from __future__ import annotations

import asyncio
import os
import uuid
from datetime import datetime, timedelta, timezone

import pytest

from app.db.models import WorkerJob
from app.services import job_queue

DATABASE_URL = os.environ.get(
    "QAUTOAI_TEST_DATABASE_URL",
    "postgresql+asyncpg://qautoai:qautoai@localhost:55432/qautoai",
)


def _engine_or_skip():
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

    engine = create_async_engine(DATABASE_URL, future=True)

    async def probe():
        async with engine.connect():
            return True

    try:
        asyncio.get_event_loop().run_until_complete(probe())
    except Exception:  # noqa: BLE001 - any connection problem means "no database here"
        pytest.skip("PostgreSQL is not reachable; skipping job queue integration tests")
    return engine, async_sessionmaker(engine, expire_on_commit=False)


ENGINE, SESSION = _engine_or_skip()


def _purge_leftovers() -> None:
    """Drop rows from earlier failed runs so claim() cannot pick them up."""
    from sqlalchemy import delete

    async def scenario():
        async with SESSION() as session:
            await session.execute(delete(WorkerJob).where(WorkerJob.idempotency_key.like("test-%")))
            await session.commit()

    asyncio.get_event_loop().run_until_complete(scenario())


_purge_leftovers()


def run(coro):
    return asyncio.get_event_loop().run_until_complete(coro)


def unique_key(name: str) -> str:
    return f"test-{name}-{uuid.uuid4()}"


async def _cleanup(key_prefix: str) -> None:
    from sqlalchemy import delete

    async with SESSION() as session:
        await session.execute(delete(WorkerJob).where(WorkerJob.idempotency_key.like(f"{key_prefix}%")))
        await session.commit()


def test_enqueue_creates_a_queued_job():
    key = unique_key("create")

    async def scenario():
        async with SESSION() as session:
            job, created = await job_queue.enqueue(session, kind=key, idempotency_key=key)
            await session.commit()
            return job.status, created, job.attempts

    status, created, attempts = run(scenario())

    assert status == job_queue.QUEUED
    assert created is True
    assert attempts == 0
    run(_cleanup(key))


def test_duplicate_enqueue_returns_the_existing_job():
    """A provider redelivering the same webhook must not double the work."""
    key = unique_key("idempotent")

    async def scenario():
        async with SESSION() as session:
            first, created_first = await job_queue.enqueue(session, kind=key, idempotency_key=key)
            await session.commit()
            second, created_second = await job_queue.enqueue(session, kind=key, idempotency_key=key)
            await session.commit()
            return first.id, created_first, second.id, created_second

    first_id, created_first, second_id, created_second = run(scenario())

    assert created_first is True
    assert created_second is False
    assert first_id == second_id
    run(_cleanup(key))


def test_claim_marks_running_and_increments_attempts():
    key = unique_key("claim")

    async def scenario():
        async with SESSION() as session:
            await job_queue.enqueue(session, kind=key, idempotency_key=key)
            await session.commit()
        async with SESSION() as session:
            job = await job_queue.claim(session, worker_id="worker-1", kinds=[key])
            await session.commit()
            return job.status, job.attempts, job.locked_by

    status, attempts, locked_by = run(scenario())

    assert status == job_queue.RUNNING
    assert attempts == 1
    assert locked_by == "worker-1"
    run(_cleanup(key))


def test_two_workers_never_claim_the_same_job():
    """SKIP LOCKED is the whole point: concurrent workers must not collide."""
    key = unique_key("exclusive")

    async def scenario():
        async with SESSION() as session:
            await job_queue.enqueue(session, kind=key, idempotency_key=key)
            await session.commit()

        # Two open transactions competing for the same row.
        async with SESSION() as a, SESSION() as b:
            first = await job_queue.claim(a, worker_id="worker-a", kinds=[key])
            second = await job_queue.claim(b, worker_id="worker-b", kinds=[key])
            await a.commit()
            await b.commit()
            return first, second

    first, second = run(scenario())

    assert first is not None, "the first worker should have claimed the job"
    assert second is None, "the second worker must skip the locked row, not take it"
    run(_cleanup(key))


def test_failure_reschedules_the_job_with_a_future_availability():
    key = unique_key("retry")

    async def scenario():
        async with SESSION() as session:
            await job_queue.enqueue(session, kind=key, idempotency_key=key, max_attempts=3)
            await session.commit()
        async with SESSION() as session:
            job = await job_queue.claim(session, worker_id="w", kinds=[key])
            retried = await job_queue.fail(session, job, "boom")
            await session.commit()
            return retried, job.status, job.attempts, job.available_at

    retried, status, attempts, available_at = run(scenario())

    assert retried is True
    assert status == job_queue.QUEUED
    assert attempts == 1
    # Backed off rather than immediately re-claimable, so a failing job cannot spin.
    assert available_at > datetime.now(timezone.utc)
    run(_cleanup(key))


def test_backed_off_job_is_not_immediately_reclaimable():
    key = unique_key("backoff")

    async def scenario():
        async with SESSION() as session:
            await job_queue.enqueue(session, kind=key, idempotency_key=key)
            await session.commit()
        async with SESSION() as session:
            job = await job_queue.claim(session, worker_id="w", kinds=[key])
            await job_queue.fail(session, job, "boom")
            await session.commit()
        async with SESSION() as session:
            again = await job_queue.claim(session, worker_id="w", kinds=[key])
            await session.commit()
            return again

    assert run(scenario()) is None, "a backed-off job must not be claimable before its delay elapses"
    run(_cleanup(key))


def test_exhausted_job_becomes_terminal_rather_than_retrying_forever():
    key = unique_key("exhausted")

    async def scenario():
        async with SESSION() as session:
            job, _ = await job_queue.enqueue(session, kind=key, idempotency_key=key, max_attempts=1)
            job.attempts = 1  # simulate the single permitted attempt having run
            retried = await job_queue.fail(session, job, "permanent failure")
            await session.commit()
            return retried, job.status, job.error_message

    retried, status, error = run(scenario())

    assert retried is False
    assert status == job_queue.FAILED
    assert "permanent failure" in error
    run(_cleanup(key))


def test_cancelled_queued_job_is_not_claimable():
    key = unique_key("cancel")

    async def scenario():
        async with SESSION() as session:
            job, _ = await job_queue.enqueue(session, kind=key, idempotency_key=key)
            await session.commit()
            job_id = job.id
        async with SESSION() as session:
            await job_queue.cancel(session, job_id)
            await session.commit()
        async with SESSION() as session:
            claimed = await job_queue.claim(session, worker_id="w", kinds=[key])
            await session.commit()
            return claimed

    assert run(scenario()) is None
    run(_cleanup(key))


def test_completing_a_job_clears_its_lock():
    key = unique_key("complete")

    async def scenario():
        async with SESSION() as session:
            await job_queue.enqueue(session, kind=key, idempotency_key=key)
            await session.commit()
        async with SESSION() as session:
            job = await job_queue.claim(session, worker_id="w", kinds=[key])
            await job_queue.complete(session, job)
            await session.commit()
            return job.status, job.locked_by

    status, locked_by = run(scenario())

    assert status == job_queue.COMPLETED
    assert locked_by is None
    run(_cleanup(key))


def test_backoff_grows_and_then_caps():
    assert job_queue.backoff_for(1).total_seconds() == 30
    assert job_queue.backoff_for(2).total_seconds() == 120
    assert job_queue.backoff_for(3).total_seconds() == 600
    assert job_queue.backoff_for(99).total_seconds() == 600, "backoff must cap, not grow unbounded"


def test_stale_running_job_is_requeued_after_a_worker_dies():
    key = unique_key("stale")

    async def scenario():
        # Single session throughout: the sweep's behaviour is what is under
        # test, not cross-session visibility, and mixing sessions here made the
        # result depend on connection-pool timing rather than on the code.
        async with SESSION() as session:
            job, _ = await job_queue.enqueue(session, kind=key, idempotency_key=key)
            # Simulate a worker that claimed the job and then died: the lock is
            # older than any plausible threshold.
            job.status = job_queue.RUNNING
            job.locked_by = "doomed-worker"
            job.locked_at = datetime.now(timezone.utc) - timedelta(hours=2)
            await session.flush()

            await job_queue.release_stale(session, older_than_seconds=900)
            await session.commit()
            return job.status, job.locked_by, job.available_at

    status, locked_by, available_at = run(scenario())

    assert status == job_queue.QUEUED, "a job whose worker died must return to the queue"
    assert locked_by is None, "the dead worker's lock must be released"
    assert available_at is not None, "a requeued job must be immediately available"
    run(_cleanup(key))


def test_stale_sweep_leaves_a_recently_locked_job_alone():
    """A worker that is merely slow must not have its job stolen."""
    key = unique_key("fresh-lock")

    async def scenario():
        async with SESSION() as session:
            job, _ = await job_queue.enqueue(session, kind=key, idempotency_key=key)
            job.status = job_queue.RUNNING
            job.locked_by = "busy-worker"
            job.locked_at = datetime.now(timezone.utc)
            await session.flush()

            await job_queue.release_stale(session, older_than_seconds=900)
            await session.commit()
            return job.status, job.locked_by

    status, locked_by = run(scenario())

    assert status == job_queue.RUNNING
    assert locked_by == "busy-worker"
    run(_cleanup(key))


def test_stale_sweep_fails_a_job_that_has_no_attempts_left():
    key = unique_key("stale-exhausted")

    async def scenario():
        async with SESSION() as session:
            job, _ = await job_queue.enqueue(session, kind=key, idempotency_key=key, max_attempts=1)
            job.status = job_queue.RUNNING
            job.attempts = 1
            job.locked_by = "doomed-worker"
            job.locked_at = datetime.now(timezone.utc) - timedelta(hours=2)
            await session.flush()

            await job_queue.release_stale(session, older_than_seconds=900)
            await session.commit()
            return job.status, job.error_message

    status, error = run(scenario())

    assert status == job_queue.FAILED, "an exhausted job must not be requeued forever"
    assert "lock expired" in (error or "")
    run(_cleanup(key))
