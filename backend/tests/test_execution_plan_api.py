"""
Read APIs for the execution pipeline.

Exercised through the real app against PostgreSQL, because the behaviour that
matters here — org scoping, pagination, and the 404 for a plan belonging to
another project — lives in the query layer, not in Python.
"""

from __future__ import annotations

import asyncio
import os
import uuid

import pytest
from fastapi.testclient import TestClient

from app.auth.security import create_access_token
from app.db.models import (
    ExecutionLog,
    ExecutionPlan,
    ExecutionStep,
    Organization,
    OrganizationMember,
    Project,
    SandboxSession,
    User,
)
from app.main import app

DATABASE_URL = os.environ.get(
    "QAUTOAI_TEST_DATABASE_URL",
    "postgresql+asyncpg://qautoai:qautoai@localhost:55432/qautoai",
)


def _session_or_skip():
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from sqlalchemy.pool import NullPool

    # NullPool matters here: fixture setup runs on its own loop while TestClient
    # drives the app on another, and a pooled asyncpg connection created on one
    # loop raises "Event loop is closed" when reused from the other.
    engine = create_async_engine(DATABASE_URL, future=True, poolclass=NullPool)

    async def probe():
        async with engine.connect():
            return True

    try:
        asyncio.new_event_loop().run_until_complete(probe())
    except Exception:  # noqa: BLE001
        pytest.skip("PostgreSQL is not reachable; skipping execution plan API tests")
    return async_sessionmaker(engine, expire_on_commit=False)


SESSION = _session_or_skip()


@pytest.fixture(scope="module")
def client():
    """
    One client, and therefore one app event loop, for the whole module.

    A fresh TestClient per test would leave the app's pooled connections bound
    to a loop that has already closed.
    """
    with TestClient(app) as test_client:
        yield test_client


def run(coro):
    """Fixture setup on a dedicated loop, disposed each time."""
    loop = asyncio.new_event_loop()
    try:
        return loop.run_until_complete(coro)
    finally:
        loop.close()


class Fixture:
    """One organization, user, project and plan, torn down afterwards."""

    def __init__(self):
        marker = uuid.uuid4().hex[:8]
        self.org_id = None
        self.project_id = None
        self.other_project_id = None
        self.plan_id = None
        self.marker = marker

    async def create(self):
        from app.auth.security import hash_password

        async with SESSION() as session:
            org = Organization(name=f"api-test-{self.marker}", slug=f"api-test-{self.marker}", plan="free")
            user = User(email=f"api-{self.marker}@example.com", password_hash=hash_password("x" * 12))
            session.add_all([org, user])
            await session.flush()

            session.add(OrganizationMember(organization_id=org.id, user_id=user.id, role="admin"))
            project = Project(organization_id=org.id, name=f"proj-{self.marker}")
            other = Project(organization_id=org.id, name=f"other-{self.marker}")
            session.add_all([project, other])
            await session.flush()

            plan = ExecutionPlan(
                project_id=project.id,
                trigger="pull_request",
                status="completed",
                branch="feature/x",
                commit_sha="abc123",
                risk_score=42,
                risk_band="medium",
                impact={"summary": "checkout touched"},
                dependency_graph={"nodes": ["a.ts"], "edges": []},
                selection={"strategy": "targeted"},
            )
            session.add(plan)
            await session.flush()

            session.add_all([
                ExecutionStep(plan_id=plan.id, name="clone", sequence=0, status="completed", duration_ms=100),
                ExecutionStep(plan_id=plan.id, name="execute_tests", sequence=1, status="failed",
                              duration_ms=200, error_message="boom"),
                SandboxSession(plan_id=plan.id, runtime="docker", status="completed", image="img"),
                ExecutionLog(plan_id=plan.id, level="info", message="cloning"),
                ExecutionLog(plan_id=plan.id, level="error", message="tests failed"),
            ])
            await session.commit()

            self.org_id, self.project_id, self.other_project_id, self.plan_id = (
                org.id, project.id, other.id, plan.id,
            )
            self.user_id = user.id

    async def destroy(self):
        from sqlalchemy import delete

        async with SESSION() as session:
            await session.execute(delete(ExecutionPlan).where(ExecutionPlan.project_id == self.project_id))
            await session.execute(delete(Project).where(Project.organization_id == self.org_id))
            await session.execute(delete(OrganizationMember).where(OrganizationMember.organization_id == self.org_id))
            await session.execute(delete(Organization).where(Organization.id == self.org_id))
            await session.execute(delete(User).where(User.id == self.user_id))
            await session.commit()

    def headers(self) -> dict:
        token, _expires_at = create_access_token(self.user_id, self.org_id, "admin")
        return {"authorization": f"Bearer {token}", "x-qautoai-organization-id": str(self.org_id)}


@pytest.fixture()
def data():
    fixture = Fixture()
    run(fixture.create())
    yield fixture
    run(fixture.destroy())


def test_listing_plans_requires_authentication(client, data):
    response = client.get(f"/api/v1/projects/{data.project_id}/execution-plans")

    assert response.status_code == 401


def test_lists_plans_for_the_project(client, data):
    response = client.get(f"/api/v1/projects/{data.project_id}/execution-plans", headers=data.headers())

    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 1
    assert body["items"][0]["id"] == str(data.plan_id)
    assert body["items"][0]["risk_band"] == "medium"


def test_plan_list_is_paginated(client, data):
    response = client.get(
        f"/api/v1/projects/{data.project_id}/execution-plans?limit=1&offset=1", headers=data.headers()
    )

    body = response.json()
    assert body["items"] == [], "offset past the end should be empty, not wrap"
    assert body["total"] == 1, "total reflects the whole result set, not the page"
    assert body["limit"] == 1 and body["offset"] == 1


def test_plan_list_filters_by_status_and_trigger(client, data):
    headers = data.headers()
    base = f"/api/v1/projects/{data.project_id}/execution-plans"

    assert client.get(f"{base}?status=completed", headers=headers).json()["total"] == 1
    assert client.get(f"{base}?status=failed", headers=headers).json()["total"] == 0
    assert client.get(f"{base}?trigger=pull_request", headers=headers).json()["total"] == 1
    assert client.get(f"{base}?branch=nope", headers=headers).json()["total"] == 0


def test_plan_detail_includes_graphs_steps_and_sandboxes(client, data):
    response = client.get(
        f"/api/v1/projects/{data.project_id}/execution-plans/{data.plan_id}", headers=data.headers()
    )

    assert response.status_code == 200
    body = response.json()
    assert body["dependency_graph"] == {"nodes": ["a.ts"], "edges": []}
    assert body["impact"]["summary"] == "checkout touched"
    assert [step["name"] for step in body["steps"]] == ["clone", "execute_tests"]
    assert body["sandbox_sessions"][0]["runtime"] == "docker"


def test_plan_from_another_project_is_not_reachable(client, data):
    """Path scoping must not be bypassable by swapping the project id."""
    response = client.get(
        f"/api/v1/projects/{data.other_project_id}/execution-plans/{data.plan_id}", headers=data.headers()
    )

    assert response.status_code == 404


def test_unknown_plan_returns_404(client, data):
    response = client.get(
        f"/api/v1/projects/{data.project_id}/execution-plans/{uuid.uuid4()}", headers=data.headers()
    )

    assert response.status_code == 404


def test_timeline_merges_steps_sandboxes_and_logs(client, data):
    response = client.get(
        f"/api/v1/projects/{data.project_id}/execution-plans/{data.plan_id}/timeline", headers=data.headers()
    )

    assert response.status_code == 200
    body = response.json()
    kinds = {entry["kind"] for entry in body["entries"]}
    assert {"step", "sandbox", "log"} <= kinds
    assert body["summary"]["steps"] == 2
    assert body["summary"]["steps_failed"] == 1
    assert body["summary"]["failed_step"] == "execute_tests"
    assert body["summary"]["isolated"] is True


def test_timeline_can_exclude_logs_for_a_compact_view(client, data):
    response = client.get(
        f"/api/v1/projects/{data.project_id}/execution-plans/{data.plan_id}/timeline?include_logs=false",
        headers=data.headers(),
    )

    kinds = {entry["kind"] for entry in response.json()["entries"]}
    assert "log" not in kinds
    assert "step" in kinds


def test_timeline_caps_log_volume(client, data):
    """An unbounded log stream would make the timeline unrenderable."""
    response = client.get(
        f"/api/v1/projects/{data.project_id}/execution-plans/{data.plan_id}/timeline?log_limit=1",
        headers=data.headers(),
    )

    logs = [entry for entry in response.json()["entries"] if entry["kind"] == "log"]
    assert len(logs) == 1


def test_logs_are_paginated_oldest_first_for_tailing(client, data):
    response = client.get(
        f"/api/v1/projects/{data.project_id}/execution-plans/{data.plan_id}/logs?limit=1",
        headers=data.headers(),
    )

    body = response.json()
    assert body["total"] == 2
    assert len(body["items"]) == 1
    assert body["items"][0]["message"] == "cloning", "oldest first, so offset advances forward"


def test_logs_filter_by_level(client, data):
    response = client.get(
        f"/api/v1/projects/{data.project_id}/execution-plans/{data.plan_id}/logs?level=error",
        headers=data.headers(),
    )

    body = response.json()
    assert body["total"] == 1
    assert body["items"][0]["message"] == "tests failed"


def test_artifacts_route_returns_an_empty_list_when_none_were_collected(client, data):
    response = client.get(
        f"/api/v1/projects/{data.project_id}/execution-plans/{data.plan_id}/artifacts", headers=data.headers()
    )

    assert response.status_code == 200
    assert response.json() == []


def test_pagination_bounds_are_enforced(client, data):
    headers = data.headers()
    base = f"/api/v1/projects/{data.project_id}/execution-plans"

    assert client.get(f"{base}?limit=0", headers=headers).status_code == 422
    assert client.get(f"{base}?limit=5000", headers=headers).status_code == 422
    assert client.get(f"{base}?offset=-1", headers=headers).status_code == 422
