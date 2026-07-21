"""
Worker liveness registry and queue metrics.

Workers upsert a heartbeat row every few seconds; the API derives whether each
is alive, stale or stopped from how fresh that heartbeat is. Queue metrics are
counted straight from `webhook_deliveries` — the real work queue — so every
number shown on the dashboard reflects a row that actually exists.

Resource fields (CPU, memory) are only ever what a worker measured with psutil;
when psutil is absent they stay null rather than being invented.
"""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import WebhookDelivery, WorkerHeartbeat

HEARTBEAT_INTERVAL_SECONDS = 5
# A worker is "alive" only if it beat within this window; longer means "stale"
# (probably crashed without a clean shutdown).
LIVENESS_THRESHOLD_SECONDS = 20
# A failed delivery that was attempted at least this many times is dead-lettered.
DEAD_LETTER_ATTEMPTS = 3


def _now() -> datetime:
    return datetime.now(timezone.utc)


async def upsert_heartbeat(
    session: AsyncSession,
    *,
    worker_id: str,
    hostname: str | None = None,
    pid: int | None = None,
    status: str = "running",
    concurrency: int = 1,
    jobs_processed: int = 0,
    current_task: str | None = None,
    cpu_percent: float | None = None,
    memory_mb: float | None = None,
    docker_available: bool | None = None,
    started_at: datetime | None = None,
    detail: str | None = None,
) -> WorkerHeartbeat:
    """Insert or refresh the heartbeat row for `worker_id`."""
    row = await session.scalar(select(WorkerHeartbeat).where(WorkerHeartbeat.worker_id == worker_id))
    now = _now()
    if row is None:
        row = WorkerHeartbeat(worker_id=worker_id, started_at=started_at or now)
        session.add(row)
    row.hostname = hostname
    row.pid = pid
    row.status = status
    row.concurrency = concurrency
    row.jobs_processed = jobs_processed
    row.current_task = current_task
    row.cpu_percent = cpu_percent
    row.memory_mb = memory_mb
    row.docker_available = docker_available
    row.detail = detail
    row.last_heartbeat_at = now
    # Reflect the *current* process's start; a restart under the same worker_id
    # reuses this row, so a stale start time would otherwise persist.
    if started_at:
        row.started_at = started_at
    row.stopped_at = None
    await session.commit()
    return row


async def mark_stopped(session: AsyncSession, worker_id: str) -> None:
    """Record a clean shutdown so the worker shows as stopped, not stale."""
    row = await session.scalar(select(WorkerHeartbeat).where(WorkerHeartbeat.worker_id == worker_id))
    if row is not None:
        row.status = "stopped"
        row.current_task = None
        row.stopped_at = _now()
        row.last_heartbeat_at = _now()
        await session.commit()


def liveness(row: WorkerHeartbeat, now: datetime | None = None) -> str:
    """'alive' | 'stale' | 'stopped', from status + heartbeat freshness."""
    if row.status == "stopped":
        return "stopped"
    now = now or _now()
    if row.last_heartbeat_at is None:
        return "stale"
    age = (now - row.last_heartbeat_at).total_seconds()
    return "alive" if age <= LIVENESS_THRESHOLD_SECONDS else "stale"


def _heartbeat_age(row: WorkerHeartbeat, now: datetime) -> float | None:
    if row.last_heartbeat_at is None:
        return None
    return max(0.0, (now - row.last_heartbeat_at).total_seconds())


async def list_workers(session: AsyncSession) -> list[dict]:
    rows = (
        await session.scalars(select(WorkerHeartbeat).order_by(WorkerHeartbeat.worker_id.asc()))
    ).all()
    now = _now()
    workers = []
    for row in rows:
        workers.append(
            {
                "worker_id": row.worker_id,
                "hostname": row.hostname,
                "pid": row.pid,
                "status": row.status,
                "liveness": liveness(row, now),
                "concurrency": row.concurrency,
                "jobs_processed": row.jobs_processed,
                "current_task": row.current_task,
                "cpu_percent": float(row.cpu_percent) if row.cpu_percent is not None else None,
                "memory_mb": float(row.memory_mb) if row.memory_mb is not None else None,
                "docker_available": row.docker_available,
                "detail": row.detail,
                "started_at": row.started_at,
                "last_heartbeat_at": row.last_heartbeat_at,
                "heartbeat_age_seconds": _heartbeat_age(row, now),
            }
        )
    return workers


async def workers_summary(session: AsyncSession) -> dict:
    workers = await list_workers(session)
    return {
        "total": len(workers),
        "alive": sum(1 for w in workers if w["liveness"] == "alive"),
        "stale": sum(1 for w in workers if w["liveness"] == "stale"),
        "stopped": sum(1 for w in workers if w["liveness"] == "stopped"),
        "workers": workers,
    }


async def queue_metrics(session: AsyncSession, organization_id=None) -> dict:
    """
    Queue depth and outcomes, counted from `webhook_deliveries`.

    Scoped to `organization_id` when given, so each organization sees its own
    queue. `queued` covers deliveries not yet picked up; `running` is in-flight;
    `retried` are deliveries a worker started more than once (after a crash or a
    released lock); `dead_letters` are failures that exhausted their attempts.
    """
    def _scoped(query):
        return query.where(WebhookDelivery.organization_id == organization_id) if organization_id else query

    status_rows = (
        await session.execute(
            _scoped(select(WebhookDelivery.status, func.count()).group_by(WebhookDelivery.status))
        )
    ).all()
    by_status = {status: count for status, count in status_rows}

    queued = by_status.get("received", 0) + by_status.get("queued", 0)
    running = by_status.get("processing", 0)
    completed = by_status.get("completed", 0)
    failed = by_status.get("failed", 0)

    retried = await session.scalar(
        _scoped(select(func.count()).select_from(WebhookDelivery).where(WebhookDelivery.attempts > 1))
    )
    dead_letters = await session.scalar(
        _scoped(
            select(func.count())
            .select_from(WebhookDelivery)
            .where(WebhookDelivery.status == "failed", WebhookDelivery.attempts >= DEAD_LETTER_ATTEMPTS)
        )
    )

    total = sum(by_status.values())
    return {
        "queued": queued,
        "running": running,
        "completed": completed,
        "failed": failed,
        "retried": int(retried or 0),
        "dead_letters": int(dead_letters or 0),
        "total": total,
        "by_status": by_status,
    }
