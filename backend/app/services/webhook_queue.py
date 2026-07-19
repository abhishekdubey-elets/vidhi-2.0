from __future__ import annotations

from uuid import UUID

from redis import asyncio as redis

from app.core.config import get_settings

QUEUE_NAME = "qautoai:webhook-deliveries"


async def enqueue_webhook_delivery(delivery_id: UUID) -> bool:
    client = redis.from_url(get_settings().redis_url, decode_responses=True)
    try:
        await client.lpush(QUEUE_NAME, str(delivery_id))
        return True
    finally:
        await client.aclose()


async def dequeue_webhook_delivery(timeout_seconds: int = 5) -> UUID | None:
    client = redis.from_url(get_settings().redis_url, decode_responses=True)
    try:
        item = await client.brpop(QUEUE_NAME, timeout=timeout_seconds)
        return UUID(item[1]) if item else None
    finally:
        await client.aclose()
