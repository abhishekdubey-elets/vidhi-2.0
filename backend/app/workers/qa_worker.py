from __future__ import annotations

import asyncio
import base64
import json
import os
import shutil
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse
from uuid import UUID

from sqlalchemy import select

from app.db.models import AIAnalysis, Execution, ExecutionPlan, Integration, Repository, TestCase, WebhookDelivery
from app.db.session import SessionLocal
from app.services.pipeline import PipelineContext, PipelineStep, run_pipeline
from app.workers.pipeline_recorder import DatabaseStepRecorder, SandboxSessionRecorder
from app.services.github_app import GitHubAppError, installation_access_token
from app.services.github_oauth import GitHubOAuthError, create_pull_request_comment, decrypt_credentials, repository_full_name
from app.services.gitlab_oauth import GitLabOAuthError, create_merge_request_note
from app.core.config import get_settings
from app.services.repository_analyzer import analyze_repository, generated_test_cases, is_test_path
from app.services.sandbox import SandboxLimits, SandboxSpec, SandboxUnavailable, select_runtime
from app.services.webhook_queue import dequeue_webhook_delivery


def delivery_branch(delivery: WebhookDelivery, repository: Repository) -> str:
    payload = delivery.payload if isinstance(delivery.payload, dict) else {}
    if delivery.provider == "github":
        pull_request = payload.get("pull_request") if isinstance(payload.get("pull_request"), dict) else {}
        head = pull_request.get("head") if isinstance(pull_request.get("head"), dict) else {}
        ref = head.get("ref") or payload.get("ref") or repository.default_branch
        return str(ref).removeprefix("refs/heads/")
    attributes = payload.get("object_attributes") if isinstance(payload.get("object_attributes"), dict) else {}
    return str(attributes.get("source_branch") or payload.get("ref") or repository.default_branch).removeprefix("refs/heads/")


async def access_token(integration: Integration) -> str:
    if integration.provider == "github_app":
        installation_id = integration.config.get("installation_id") if isinstance(integration.config, dict) else None
        if not isinstance(installation_id, str):
            raise GitHubAppError("GitHub App installation is invalid")
        return await installation_access_token(installation_id)
    credentials = decrypt_credentials(integration.encrypted_credentials)
    return str(credentials["access_token"])


async def clone_repository(repository: Repository, provider: str, token: str, branch: str, destination: Path) -> None:
    user = "x-access-token" if provider == "github" else "oauth2"
    authorization = base64.b64encode(f"{user}:{token}".encode("utf-8")).decode("ascii")
    host = urlparse(repository.url).hostname
    if not host:
        raise RuntimeError("Repository URL is invalid")
    environment = os.environ.copy()
    environment.update(
        {
            "GIT_CONFIG_COUNT": "1",
            "GIT_CONFIG_KEY_0": f"http.https://{host}/.extraheader",
            "GIT_CONFIG_VALUE_0": f"AUTHORIZATION: basic {authorization}",
        }
    )
    process = await asyncio.create_subprocess_exec(
        "git",
        "clone",
        "--depth",
        "1",
        "--branch",
        branch,
        repository.url,
        str(destination),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
        env=environment,
    )
    _, stderr = await process.communicate()
    if process.returncode != 0:
        raise RuntimeError(f"Repository clone failed: {stderr.decode('utf-8', errors='replace')[-500:]}")


def local_analysis(repository: Repository, branch: str, root: Path) -> dict:
    paths: list[str] = []
    contents: dict[str, str] = {}
    for file_path in root.rglob("*"):
        if not file_path.is_file() or ".git" in file_path.parts or "node_modules" in file_path.parts:
            continue
        relative = file_path.relative_to(root).as_posix()
        paths.append(relative)
        if file_path.suffix in {".py", ".js", ".jsx", ".ts", ".tsx"} and (is_test_path(relative) or "route" in relative.lower() or "router" in relative.lower() or relative.endswith(("app.tsx", "main.tsx", "index.tsx"))):
            try:
                contents[relative] = file_path.read_text(encoding="utf-8")
            except UnicodeDecodeError:
                continue
    return analyze_repository(
        repository_id=str(repository.id),
        repository_url=repository.url,
        full_name=repository.url.removesuffix(".git"),
        branch=branch,
        paths=paths,
        contents=contents,
        tree_truncated=False,
        commits=[],
        pull_requests=[],
    )


def review_reference(delivery: WebhookDelivery) -> tuple[int, int] | None:
    payload = delivery.payload if isinstance(delivery.payload, dict) else {}
    if delivery.provider == "github":
        pull_request = payload.get("pull_request") if isinstance(payload.get("pull_request"), dict) else {}
        number = payload.get("number")
        return (0, int(number)) if isinstance(number, int) and pull_request else None
    attributes = payload.get("object_attributes") if isinstance(payload.get("object_attributes"), dict) else {}
    project = payload.get("project") if isinstance(payload.get("project"), dict) else {}
    iid = attributes.get("iid")
    project_id = project.get("id")
    return (int(project_id), int(iid)) if isinstance(project_id, int) and isinstance(iid, int) else None


def playwright_counts(report: dict) -> tuple[int, int, int, int]:
    total = passed = failed = skipped = 0

    def walk(suite: dict) -> None:
        nonlocal total, passed, failed, skipped
        for spec in suite.get("specs", []):
            if not isinstance(spec, dict):
                continue
            for test in spec.get("tests", []):
                if not isinstance(test, dict):
                    continue
                results = test.get("results") if isinstance(test.get("results"), list) else []
                if not results:
                    skipped += 1
                    total += 1
                    continue
                for result in results:
                    status = result.get("status") if isinstance(result, dict) else ""
                    total += 1
                    if status == "passed":
                        passed += 1
                    elif status == "skipped":
                        skipped += 1
                    else:
                        failed += 1
        for child in suite.get("suites", []):
            if isinstance(child, dict):
                walk(child)

    walk(report)
    return total, passed, failed, skipped


async def execute_playwright(
    project_id: UUID, branch: str, root: Path, plan_id: UUID | None = None
) -> tuple[Execution | None, dict]:
    test_files = [path for path in root.rglob("*") if path.is_file() and ".git" not in path.parts and is_test_path(path.relative_to(root).as_posix())]
    if not test_files:
        return None, {"executed": False, "reason": "No Playwright test files detected"}
    settings = get_settings()
    limits = SandboxLimits(
        memory=settings.sandbox_memory,
        cpus=settings.sandbox_cpus,
        pids=settings.sandbox_pids_limit,
        timeout_seconds=settings.sandbox_timeout_seconds,
        network=settings.sandbox_network,
    )
    try:
        sandbox, warning = select_runtime(settings.sandbox_policy, image=settings.sandbox_image, limits=limits)
    except SandboxUnavailable as exc:
        # Fail closed: repository code is not executed on the host just because
        # a container runtime is missing. The refusal is recorded so the plan
        # timeline shows why nothing ran.
        if plan_id is not None:
            await SandboxSessionRecorder(plan_id).record_unavailable(str(exc))
        return None, {"executed": False, "reason": str(exc), "sandbox": "unavailable"}

    isolated = sandbox.runtime == "docker"

    binary = root / "node_modules" / ".bin" / "playwright"
    if not binary.exists() and (root / "package-lock.json").exists():
        install_result = await sandbox.run(
            SandboxSpec(command=["npm", "ci", "--ignore-scripts"]), root
        )
        if not install_result.succeeded:
            return None, {
                "executed": False,
                "reason": f"npm ci failed: {install_result.stderr[-500:]}",
                "sandbox": sandbox.runtime,
            }
    if not binary.exists():
        return None, {"executed": False, "reason": "Repository dependencies are not installed; Playwright was not run"}
    # Browser installation is skipped under isolation: the sandbox image ships
    # browsers already, and `--with-deps` installs system packages as root,
    # which the container deliberately cannot do.
    if not isolated:
        browser_install = await asyncio.create_subprocess_exec(
            str(binary), "install", "--with-deps", "chromium", cwd=str(root), stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE
        )
        _, browser_stderr = await browser_install.communicate()
        if browser_install.returncode != 0:
            return None, {
                "executed": False,
                "reason": f"Playwright browser installation failed: {browser_stderr.decode('utf-8', errors='replace')[-500:]}",
                "sandbox": sandbox.runtime,
            }

    # The repository's own test files run here. This is the untrusted code, so
    # it goes through the sandbox rather than a bare subprocess on the host.
    sessions = SandboxSessionRecorder(plan_id) if plan_id is not None else None
    session_id = (
        await sessions.start(sandbox.runtime, settings.sandbox_image if isolated else None)
        if sessions
        else None
    )
    run_result = await sandbox.run(
        SandboxSpec(command=["npx", "playwright", "test", "--reporter=json"]), root
    )
    if sessions:
        await sessions.finish(
            session_id,
            status="timed_out" if run_result.timed_out else ("completed" if run_result.succeeded else "failed"),
            external_id=run_result.container_id,
            error=run_result.stderr[-2000:] if not run_result.succeeded else None,
        )
    if run_result.timed_out:
        return None, {
            "executed": False,
            "reason": run_result.stderr,
            "sandbox": sandbox.runtime,
            "timed_out": True,
        }
    try:
        report = json.loads(run_result.stdout)
    except (UnicodeDecodeError, json.JSONDecodeError):
        report = {}
    total, passed, failed, skipped = playwright_counts(report if isinstance(report, dict) else {})
    execution = Execution(
        project_id=project_id,
        status="passed" if run_result.succeeded else "failed",
        total_tests=total,
        passed_tests=passed,
        failed_tests=failed,
        skipped_tests=skipped,
        duration_seconds=0,
        branch=branch,
        browsers=["playwright"],
    )
    return execution, {
        "executed": True,
        "status": execution.status,
        "total_tests": total,
        "passed_tests": passed,
        "failed_tests": failed,
        "stderr": run_result.stderr[-1000:] if not run_result.succeeded else None,
        "sandbox": sandbox.runtime,
        "isolated": isolated,
    }


def _plan_trigger(delivery: WebhookDelivery) -> str:
    """Map a provider event onto the trigger vocabulary stored on the plan."""
    event = str(getattr(delivery, "event", "") or "").lower()
    if "pull_request" in event or "merge_request" in event:
        return "pull_request"
    if "push" in event:
        return "push"
    if "release" in event:
        return "release"
    if "tag" in event:
        return "tag"
    return event or "webhook"


async def process_delivery(delivery_id: UUID) -> None:
    """
    Run the QA pipeline for one webhook delivery.

    The observable contract is unchanged: the same delivery status transitions,
    the same `delivery.result` keys, and the same exceptions treated as failure.
    What is new is that the work is decomposed into recorded `ExecutionStep`
    rows hanging off an `ExecutionPlan`, so a run can be inspected stage by stage
    and a failure points at the stage that caused it.

    A fresh plan is created per attempt. The runner supports skipping
    already-completed steps, but that is only safe once step outputs are
    rehydrated into the context on resume — until then, resuming mid-pipeline
    would skip the clone while still needing the checkout it produced.
    """
    async with SessionLocal() as session:
        delivery_result = await session.execute(select(WebhookDelivery).where(WebhookDelivery.id == delivery_id).with_for_update(skip_locked=True))
        delivery = delivery_result.scalar_one_or_none()
        if delivery is None or delivery.status in {"processing", "completed"}:
            return
        delivery.status = "processing"
        await session.commit()
        if not delivery.repository_id or not delivery.project_id or not delivery.integration_id:
            delivery.status = "completed"
            delivery.result = {"reason": "No matching attached repository"}
            delivery.processed_at = datetime.now(timezone.utc)
            await session.commit()
            return
        repository = (await session.execute(select(Repository).where(Repository.id == delivery.repository_id))).scalar_one()
        integration = (await session.execute(select(Integration).where(Integration.id == delivery.integration_id))).scalar_one()
        branch = delivery_branch(delivery, repository)
        checkout = Path(tempfile.mkdtemp(prefix="qautoai-"))

        # Reuse an unfinished plan for this delivery so a retry resumes rather
        # than starting over. Steps that already succeeded are skipped and their
        # recorded output is rehydrated into the context; ephemeral steps (the
        # clone, the access token) re-run because their product did not survive.
        plan = await session.scalar(
            select(ExecutionPlan)
            .where(
                ExecutionPlan.webhook_delivery_id == delivery.id,
                ExecutionPlan.status.notin_(("completed", "cancelled")),
            )
            .order_by(ExecutionPlan.created_at.desc())
            .limit(1)
        )
        if plan is None:
            plan = ExecutionPlan(
                project_id=delivery.project_id,
                repository_id=delivery.repository_id,
                webhook_delivery_id=delivery.id,
                trigger=_plan_trigger(delivery),
                status="running",
                branch=branch,
                started_at=datetime.now(timezone.utc),
            )
            session.add(plan)
        else:
            plan.status = "running"
            plan.error_message = None
        await session.commit()

        recorder = DatabaseStepRecorder(plan.id)
        context = PipelineContext(plan_id=plan.id)

        async def step_authenticate(ctx: PipelineContext) -> dict:
            ctx.set("token", await access_token(integration))
            return {"provider": integration.provider}

        async def step_clone(ctx: PipelineContext) -> dict:
            await clone_repository(repository, delivery.provider, ctx.require("token"), branch, checkout)
            return {"branch": branch, "checkout": str(checkout)}

        async def step_analyze(ctx: PipelineContext) -> dict:
            output = local_analysis(repository, branch, checkout)
            ctx.set("output", output)
            # The full analysis is stored, not just the counts: `publish_review`
            # reads it, and on resume this row is the only copy left.
            return {"output": output, "counts": output.get("counts", {})}

        async def step_execute(ctx: PipelineContext) -> dict:
            execution, execution_result = await execute_playwright(delivery.project_id, branch, checkout, plan.id)
            ctx.set("execution", execution)
            ctx.set("execution_result", execution_result)
            return execution_result

        async def step_persist(ctx: PipelineContext) -> dict:
            # One commit covering analysis, generated cases and the execution,
            # matching the transaction boundary this worker has always used.
            output = ctx.require("output")
            analysis = AIAnalysis(
                project_id=delivery.project_id,
                kind=f"{delivery.provider}_webhook_analysis",
                input_ref=str(delivery.id),
                output=output,
            )
            session.add(analysis)
            existing = await session.execute(select(TestCase).where(TestCase.project_id == delivery.project_id))
            keys = {case.source_trace.get("dedupe_key") for case in existing.scalars().all() if isinstance(case.source_trace, dict)}
            created = 0
            for case_payload in generated_test_cases(output):
                if case_payload["source_trace"]["dedupe_key"] in keys:
                    continue
                session.add(TestCase(project_id=delivery.project_id, **case_payload))
                created += 1
            execution = ctx.get("execution")
            if execution:
                session.add(execution)
            await session.commit()

            ctx.set("analysis_id", str(analysis.id))
            ctx.set("created", created)
            if execution is not None:
                plan.execution_id = execution.id
                await session.commit()
            return {"created_test_cases": created, "analysis_id": str(analysis.id)}

        async def step_publish(ctx: PipelineContext) -> dict:
            output = ctx.require("output")
            execution_result = ctx.require("execution_result")
            execution_summary = (
                f" Playwright executed {execution_result['total_tests']} tests with {execution_result['failed_tests']} failures."
                if execution_result["executed"]
                else f" Playwright was not run: {execution_result['reason']}."
            )
            comment = f"QAutoAI re-analyzed `{branch}`. Detected {output['counts']['routes_detected']} routes and {output['counts']['api_endpoints_detected']} API endpoints; created {ctx.get('created')} new draft test cases.{execution_summary}"
            reference = review_reference(delivery)
            if reference:
                if delivery.provider == "github":
                    await create_pull_request_comment(ctx.get("token"), repository_full_name(repository.url), reference[1], comment)
                else:
                    await create_merge_request_note(ctx.get("token"), reference[0], reference[1], comment)
            ctx.set("comment_posted", bool(reference))
            return {"comment_posted": bool(reference)}

        async def step_cleanup(ctx: PipelineContext) -> dict:
            shutil.rmtree(checkout, ignore_errors=True)
            return {"removed": str(checkout)}

        # `ephemeral` marks a step whose product cannot outlive the process, so
        # it re-runs on resume. `restores` names the context keys rebuilt from a
        # skipped step's stored output.
        steps = [
            # A short-lived installation token, never persisted.
            PipelineStep("authenticate", step_authenticate, ephemeral=True),
            # The checkout is a temp directory that cleanup already deleted.
            PipelineStep("clone", step_clone, ephemeral=True),
            PipelineStep("analyze", step_analyze, restores=("output",)),
            # Hands `persist` a live ORM instance, which JSONB cannot carry.
            PipelineStep("execute_tests", step_execute, ephemeral=True),
            PipelineStep("persist", step_persist, restores=("analysis_id", "created")),
            PipelineStep("publish_review", step_publish, restores=("comment_posted",)),
            # Always runs, so an early failure cannot leak the checkout.
            PipelineStep("cleanup", step_cleanup, cleanup=True),
        ]

        try:
            result = await run_pipeline(steps, context, recorder)
            if result.rehydrated:
                context.log(f"resumed with restored context: {', '.join(result.rehydrated)}")
            await recorder.flush_logs(context.logs)

            plan.status = result.status
            plan.duration_ms = result.duration_ms
            plan.finished_at = datetime.now(timezone.utc)
            plan.error_message = result.error

            if result.succeeded:
                delivery.status = "completed"
                delivery.result = {
                    "branch": branch,
                    "created_test_cases": context.get("created", 0),
                    "analysis_id": context.get("analysis_id"),
                    "execution": context.get("execution_result"),
                    "comment_posted": bool(context.get("comment_posted")),
                    "plan_id": str(plan.id),
                }
            else:
                # Preserves the previous outcome for a mid-run failure: the
                # business transaction is discarded and the delivery is failed.
                await session.rollback()
                delivery.status = "failed"
                delivery.error_message = (result.error or f"Pipeline stopped at '{result.failed}'")[:4000]
            delivery.processed_at = datetime.now(timezone.utc)
            await session.commit()
        except (GitHubAppError, GitHubOAuthError, GitLabOAuthError, RuntimeError, OSError) as exc:
            # The runner converts handler failures into a result, so reaching
            # here means the failure was outside a step.
            await session.rollback()
            delivery.status = "failed"
            delivery.error_message = str(exc)[:4000]
            delivery.processed_at = datetime.now(timezone.utc)
            await session.commit()
        finally:
            shutil.rmtree(checkout, ignore_errors=True)


async def recover_pending_delivery() -> UUID | None:
    async with SessionLocal() as session:
        result = await session.execute(
            select(WebhookDelivery.id)
            .where(WebhookDelivery.status.in_(("received", "queued")))
            .order_by(WebhookDelivery.created_at.asc())
            .limit(1)
            .with_for_update(skip_locked=True)
        )
        return result.scalar_one_or_none()


async def main() -> None:
    while True:
        delivery_id = await dequeue_webhook_delivery() or await recover_pending_delivery()
        if delivery_id:
            await process_delivery(delivery_id)


if __name__ == "__main__":
    asyncio.run(main())
