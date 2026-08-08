from __future__ import annotations

import asyncio
import base64
import contextlib
import json
import os
import shutil
import signal
import socket
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse
from uuid import UUID

from sqlalchemy import select

from app.db.models import (
    AIAnalysis,
    Execution,
    ExecutionPlan,
    Integration,
    QualityScore,
    Repository,
    TestCase,
    WebhookDelivery,
)
from app.db.session import SessionLocal
from app.services.pipeline import PipelineContext, PipelineStep, run_pipeline
from app.workers.pipeline_recorder import DatabaseStepRecorder, SandboxSessionRecorder
from app.services.github_app import GitHubAppError, installation_access_token
from app.services.github_oauth import (
    GitHubOAuthError,
    create_check_run,
    create_pull_request_comment,
    create_pull_request_review,
    decrypt_credentials,
    repository_full_name,
)
from app.services.gitlab_oauth import GitLabOAuthError, create_commit_status, create_merge_request_note
from app.core.config import get_settings
from app.services.dependency_graph import build_dependency_graph
from app.services.impact_analysis import analyze_impact
from app.services.pr_review import (
    CHECK_RUN_NAME,
    check_run_conclusion,
    check_run_title,
    commit_status_state,
    compose_check_run_output,
    compose_pr_review,
    review_event,
)
from app.services.quality_score import score_quality
from app.services.repository_analyzer import (
    analyze_repository,
    generated_test_cases,
    generated_test_cases_for_gaps,
    is_test_path,
)
from app.services.sandbox import SandboxLimits, SandboxSpec, SandboxUnavailable, select_runtime
from app.services.test_selection import select_tests
from app.services.webhook_manager import delivery_matches_triggers
from app.services.webhook_queue import dequeue_webhook_delivery
from app.services import worker_registry

# Source files read into the dependency graph. Bounded so a large monorepo
# cannot exhaust memory inside a webhook handler; anything skipped by the cap is
# simply absent from the graph, never guessed at.
SOURCE_EXTENSIONS = {".py", ".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs"}
IGNORED_DIRS = {".git", "node_modules", ".next", "dist", "build", "__pycache__", ".venv", "venv"}
MAX_SOURCE_FILES = 4000
MAX_SOURCE_BYTES = 400_000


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


def read_source_contents(root: Path) -> dict[str, str]:
    """
    Read the repository's source files into a `{relative_path: contents}` map for
    the dependency graph. Bounded, and only decodable text is included — a binary
    or oversized file is skipped rather than corrupting the graph.
    """
    contents: dict[str, str] = {}
    for file_path in root.rglob("*"):
        if len(contents) >= MAX_SOURCE_FILES:
            break
        if not file_path.is_file() or file_path.suffix not in SOURCE_EXTENSIONS:
            continue
        if any(part in IGNORED_DIRS for part in file_path.parts):
            continue
        try:
            if file_path.stat().st_size > MAX_SOURCE_BYTES:
                continue
            contents[file_path.relative_to(root).as_posix()] = file_path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
    return contents


def changed_files_from_payload(delivery: WebhookDelivery) -> tuple[list[str], str | None]:
    """
    Extract changed file paths and the head commit SHA from a webhook payload.

    Push events carry per-commit `added`/`modified`/`removed` lists, so nothing
    has to be inferred. Pull/merge request payloads do not, so this returns an
    empty file list for them and the caller falls back to a git diff.
    """
    payload = delivery.payload if isinstance(delivery.payload, dict) else {}
    files: set[str] = set()

    def collect(commit: object) -> None:
        if not isinstance(commit, dict):
            return
        for key in ("added", "modified", "removed"):
            for entry in commit.get(key) or []:
                if isinstance(entry, str) and entry:
                    files.add(entry.replace("\\", "/"))

    if delivery.provider == "github":
        pull_request = payload.get("pull_request") if isinstance(payload.get("pull_request"), dict) else {}
        head = pull_request.get("head") if isinstance(pull_request.get("head"), dict) else {}
        head_commit = payload.get("head_commit") if isinstance(payload.get("head_commit"), dict) else {}
        head_sha = head.get("sha") or payload.get("after") or head_commit.get("id")
        for commit in payload.get("commits") or []:
            collect(commit)
        collect(head_commit)
    else:
        attributes = payload.get("object_attributes") if isinstance(payload.get("object_attributes"), dict) else {}
        last_commit = attributes.get("last_commit") if isinstance(attributes.get("last_commit"), dict) else {}
        head_sha = payload.get("checkout_sha") or payload.get("after") or last_commit.get("id")
        for commit in payload.get("commits") or []:
            collect(commit)

    return sorted(files), (str(head_sha) if head_sha else None)


def _base_ref(delivery: WebhookDelivery) -> str | None:
    """The branch a pull/merge request targets, for a diff-based change set."""
    payload = delivery.payload if isinstance(delivery.payload, dict) else {}
    if delivery.provider == "github":
        pull_request = payload.get("pull_request") if isinstance(payload.get("pull_request"), dict) else {}
        base = pull_request.get("base") if isinstance(pull_request.get("base"), dict) else {}
        ref = base.get("ref")
        return str(ref) if ref else None
    attributes = payload.get("object_attributes") if isinstance(payload.get("object_attributes"), dict) else {}
    ref = attributes.get("target_branch")
    return str(ref) if ref else None


async def git_changed_files(
    repository: Repository, provider: str, token: str, base_ref: str, root: Path
) -> list[str]:
    """
    Changed files for a pull request, computed from the checkout by fetching the
    base branch and diffing it against HEAD.

    Best-effort: a shallow clone may not share history with the base, so a
    two-dot diff is used (tree vs tree), which always resolves. Any failure
    returns an empty list, and the caller treats an unknown change set as a
    reason to run the full suite rather than guess.
    """
    user = "x-access-token" if provider == "github" else "oauth2"
    authorization = base64.b64encode(f"{user}:{token}".encode("utf-8")).decode("ascii")
    host = urlparse(repository.url).hostname
    if not host:
        return []
    environment = os.environ.copy()
    environment.update(
        {
            "GIT_CONFIG_COUNT": "1",
            "GIT_CONFIG_KEY_0": f"http.https://{host}/.extraheader",
            "GIT_CONFIG_VALUE_0": f"AUTHORIZATION: basic {authorization}",
        }
    )
    try:
        fetch = await asyncio.create_subprocess_exec(
            "git", "fetch", "--depth", "1", "origin", base_ref,
            cwd=str(root), stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE, env=environment,
        )
        _, fetch_err = await fetch.communicate()
        if fetch.returncode != 0:
            return []
        diff = await asyncio.create_subprocess_exec(
            "git", "diff", "--name-only", "FETCH_HEAD", "HEAD",
            cwd=str(root), stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE, env=environment,
        )
        stdout, _ = await diff.communicate()
        if diff.returncode != 0:
            return []
    except OSError:
        return []
    return sorted({line.strip().replace("\\", "/") for line in stdout.decode("utf-8", errors="replace").splitlines() if line.strip()})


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


def gitlab_project_id(delivery: WebhookDelivery) -> int | None:
    """
    The GitLab project a delivery belongs to.

    Read from the payload's `project` rather than from `review_reference`, which
    only resolves for merge-request events — a commit status is just as valid on
    a push, and that is the case `review_reference` returns None for.
    """
    payload = delivery.payload if isinstance(delivery.payload, dict) else {}
    project = payload.get("project") if isinstance(payload.get("project"), dict) else {}
    project_id = project.get("id")
    return int(project_id) if isinstance(project_id, int) else None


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
    project_id: UUID,
    branch: str,
    root: Path,
    plan_id: UUID | None = None,
    selected_paths: list[str] | None = None,
) -> tuple[Execution | None, dict]:
    test_files = [path for path in root.rglob("*") if path.is_file() and ".git" not in path.parts and is_test_path(path.relative_to(root).as_posix())]
    if not test_files:
        return None, {"executed": False, "reason": "No Playwright test files detected"}

    # Targeted run: intersect the selected paths with the specs Playwright can
    # actually run. If the selection names only non-Playwright tests (cypress,
    # pytest), fall back to the whole suite — an empty targeted run would report
    # success without having verified anything.
    targeted_specs: list[str] = []
    if selected_paths:
        selected_set = {path.replace("\\", "/") for path in selected_paths}
        targeted_specs = [
            path.relative_to(root).as_posix()
            for path in test_files
            if path.relative_to(root).as_posix() in selected_set
        ]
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
    command = ["npx", "playwright", "test", "--reporter=json"]
    if targeted_specs:
        command += targeted_specs
    run_result = await sandbox.run(SandboxSpec(command=command), root)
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
        "skipped_tests": skipped,
        "stderr": run_result.stderr[-1000:] if not run_result.succeeded else None,
        "sandbox": sandbox.runtime,
        "isolated": isolated,
        "scope": "targeted" if targeted_specs else "full",
        "spec_files_run": len(targeted_specs) if targeted_specs else len(test_files),
    }


def _plan_trigger(delivery: WebhookDelivery) -> str:
    """Map a provider event onto the trigger vocabulary stored on the plan."""
    # The delivery stores the event under `event_type`; fall back to `event` in
    # case a caller sets that instead. Reading a missing attribute previously
    # made every plan's trigger default to "webhook".
    event = str(getattr(delivery, "event_type", "") or getattr(delivery, "event", "") or "").lower()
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
        # Each processing start is an attempt; >1 means this delivery was
        # re-run (recovered after a crash or a released stale lock).
        delivery.attempts = (delivery.attempts or 0) + 1
        await session.commit()
        if not delivery.repository_id or not delivery.project_id or not delivery.integration_id:
            delivery.status = "completed"
            delivery.result = {"reason": "No matching attached repository"}
            delivery.processed_at = datetime.now(timezone.utc)
            await session.commit()
            return
        repository = (await session.execute(select(Repository).where(Repository.id == delivery.repository_id))).scalar_one()
        integration = (await session.execute(select(Integration).where(Integration.id == delivery.integration_id))).scalar_one()

        # Honour the repository's configured triggers. A delivery for an event the
        # user did not opt into (e.g. a plain push when only merges should run) is
        # acknowledged and skipped rather than turned into a pipeline run.
        triggers = (repository.webhook or {}).get("triggers") if isinstance(repository.webhook, dict) else None
        if not delivery_matches_triggers(triggers or [], delivery.event_type, delivery.payload if isinstance(delivery.payload, dict) else {}):
            delivery.status = "completed"
            delivery.result = {"skipped": True, "reason": "Event does not match the repository's pipeline triggers"}
            delivery.processed_at = datetime.now(timezone.utc)
            await session.commit()
            return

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

        async def step_impact(ctx: PipelineContext) -> dict:
            # What changed, what it touches, and which tests are worth running.
            # The dependency graph is built from the checkout the clone produced,
            # so every edge is real; the change set comes from the webhook payload
            # (push) or a git diff against the base branch (pull request).
            contents = read_source_contents(checkout)
            graph = build_dependency_graph(contents)
            changed, head_sha = changed_files_from_payload(delivery)
            change_source = "webhook_payload"
            if not changed:
                base_ref = _base_ref(delivery)
                if base_ref:
                    changed = await git_changed_files(
                        repository, delivery.provider, ctx.require("token"), base_ref, checkout
                    )
                    change_source = f"git_diff_vs_{base_ref}" if changed else "undetermined"
                else:
                    change_source = "undetermined"

            impact = analyze_impact(changed, graph, contents)
            test_files = [
                path.relative_to(checkout).as_posix()
                for path in checkout.rglob("*")
                if path.is_file()
                and ".git" not in path.parts
                and is_test_path(path.relative_to(checkout).as_posix())
            ]
            # No history signals are passed: we do not store per-test failure
            # counts yet, and inventing them would be a fabricated ranking.
            plan_selection = select_tests(impact, test_files)

            impact_dict = impact.to_dict()
            # The graph is stored in its own column, so drop the copy nested in
            # the impact document rather than persisting it twice.
            graph_dict = impact_dict.pop("dependency_graph", graph.to_dict())
            selection_dict = plan_selection.to_dict()
            selected_paths = [item.path for item in plan_selection.selected]

            plan.impact = impact_dict
            plan.dependency_graph = graph_dict
            plan.selection = selection_dict
            plan.strategy = plan_selection.strategy
            plan.risk_score = impact.risk_score
            plan.risk_band = impact.risk_band
            if head_sha:
                plan.commit_sha = head_sha
            await session.commit()

            ctx.set("impact", impact_dict)
            ctx.set("selection", selection_dict)
            ctx.set("strategy", plan_selection.strategy)
            ctx.set("commit_sha", head_sha)
            ctx.set("selected_test_paths", selected_paths)
            ctx.log(
                f"impact: {impact.risk_band} risk ({impact.risk_score}); "
                f"strategy '{plan_selection.strategy}'; selected {len(selected_paths)} of {len(test_files)} tests; "
                f"{len(selection_dict.get('gaps', []))} coverage gaps; change set via {change_source}"
            )
            return {
                "strategy": plan_selection.strategy,
                "risk_score": impact.risk_score,
                "risk_band": impact.risk_band,
                "commit_sha": head_sha,
                "changed_files_source": change_source,
                "changed_files_count": len(changed),
                "selected_test_paths": selected_paths,
                "selection": selection_dict,
                "impact": impact_dict,
            }

        async def step_execute(ctx: PipelineContext) -> dict:
            # Only a targeted plan narrows the run; "full"/"none" run everything so
            # a run never silently verifies less than the selector intended.
            strategy = ctx.get("strategy")
            selected = ctx.get("selected_test_paths") if strategy == "targeted" else None
            execution, execution_result = await execute_playwright(
                delivery.project_id, branch, checkout, plan.id, selected
            )
            ctx.set("execution", execution)
            ctx.set("execution_result", execution_result)
            return execution_result

        async def step_persist(ctx: PipelineContext) -> dict:
            # One commit covering analysis, generated cases, the execution and the
            # quality score, matching the transaction boundary this worker has
            # always used.
            output = ctx.require("output")
            selection = ctx.get("selection") or {}
            impact = ctx.get("impact") or {}
            execution_result = ctx.get("execution_result") or {}
            analysis = AIAnalysis(
                project_id=delivery.project_id,
                kind=f"{delivery.provider}_webhook_analysis",
                input_ref=str(delivery.id),
                output=output,
            )
            session.add(analysis)
            existing = await session.execute(select(TestCase).where(TestCase.project_id == delivery.project_id))
            keys = {case.source_trace.get("dedupe_key") for case in existing.scalars().all() if isinstance(case.source_trace, dict)}

            # Draft cases from detected routes/endpoints, plus cases aimed at the
            # coverage gaps the selector found — impacted modules with no test.
            gap_cases = generated_test_cases_for_gaps(
                selection.get("gaps", []),
                repository_id=str(repository.id),
                repository_url=repository.url,
                branch=branch,
            )
            created = 0
            gap_created = 0
            for case_payload in [*generated_test_cases(output), *gap_cases]:
                key = case_payload["source_trace"]["dedupe_key"]
                if key in keys:
                    continue
                keys.add(key)  # guard against duplicates within this same batch
                session.add(TestCase(project_id=delivery.project_id, **case_payload))
                created += 1
                if case_payload["source_trace"].get("kind") == "coverage_gap":
                    gap_created += 1

            execution = ctx.get("execution")
            if execution:
                session.add(execution)

            # Quality is measured only from real signals: the execution result,
            # the coverage gaps and the change risk. When tests did not run, the
            # score says so rather than inventing a pass rate.
            quality = score_quality(
                execution_result=execution_result, selection=selection, impact=impact
            )
            session.add(
                QualityScore(
                    plan_id=plan.id,
                    project_id=delivery.project_id,
                    score=quality.score,
                    band=quality.band,
                    components=quality.components,
                    summary=quality.summary,
                )
            )
            await session.commit()

            ctx.set("analysis_id", str(analysis.id))
            ctx.set("created", created)
            ctx.set("quality", quality.to_dict())
            if execution is not None:
                plan.execution_id = execution.id
                await session.commit()
            return {
                "created_test_cases": created,
                "coverage_gap_tests": gap_created,
                "analysis_id": str(analysis.id),
                "quality": quality.to_dict(),
            }

        def review_body(ctx: PipelineContext) -> str:
            # A structured, multi-section review composed entirely from this run's
            # real results — impact, selection, execution, quality and the drafts
            # created. Nothing is asserted that the pipeline did not produce.
            #
            # Recomposed per step rather than threaded through the context, so the
            # check run and the review stay independent: either can run, resume or
            # fail without the other having gone first.
            return compose_pr_review(
                branch=branch,
                analysis=ctx.require("output"),
                impact=ctx.get("impact") or {},
                selection=ctx.get("selection") or {},
                execution_result=ctx.require("execution_result"),
                quality=ctx.get("quality") or {},
                created_test_cases=int(ctx.get("created") or 0),
            )

        async def step_publish(ctx: PipelineContext) -> dict:
            body = review_body(ctx)
            reference = review_reference(delivery)
            event = review_event(
                execution_result=ctx.require("execution_result"), quality=ctx.get("quality") or {}
            )
            if not reference:
                ctx.set("comment_posted", False)
                return {"comment_posted": False, "review": body, "event": event}

            if delivery.provider != "github":
                await create_merge_request_note(ctx.get("token"), reference[0], reference[1], body)
                ctx.set("comment_posted", True)
                return {"comment_posted": True, "review": body, "event": "note"}

            full_name = repository_full_name(repository.url)
            try:
                await create_pull_request_review(ctx.get("token"), full_name, reference[1], body, event)
                ctx.set("comment_posted", True)
                return {"comment_posted": True, "review": body, "event": event}
            except GitHubOAuthError as exc:
                # A formal review can be refused for reasons that say nothing about
                # the run — most commonly REQUEST_CHANGES on a pull request the
                # token's own user opened, which GitHub rejects outright. Falling
                # back to a plain comment keeps the results on the PR rather than
                # losing them to a publishing technicality.
                await create_pull_request_comment(ctx.get("token"), full_name, reference[1], body)
                ctx.set("comment_posted", True)
                return {
                    "comment_posted": True,
                    "review": body,
                    "event": "comment",
                    "review_fallback": str(exc),
                }

        async def step_publish_check(ctx: PipelineContext) -> dict:
            """
            Publish the verdict onto the commit, so it shows on the change's status
            bar and can participate in a merge gate.

            GitHub gets a check run, GitLab a commit status. Both carry the same
            verdict from `check_run_conclusion`; only the vocabulary differs.
            """
            head_sha = ctx.get("commit_sha")
            if not head_sha:
                # Without a commit there is nothing to attach the status to.
                # Reported rather than guessed at — falling back to the branch head
                # would risk marking a commit this run never analysed.
                return {"created": False, "reason": "delivery carried no head commit sha"}

            execution_result = ctx.require("execution_result")
            quality = ctx.get("quality") or {}

            if delivery.provider == "gitlab":
                project_id = gitlab_project_id(delivery)
                if project_id is None:
                    return {"created": False, "reason": "delivery carried no GitLab project id"}
                state = commit_status_state(execution_result=execution_result, quality=quality)
                result = await create_commit_status(
                    ctx.require("token"),
                    project_id,
                    str(head_sha),
                    state=state,
                    name=CHECK_RUN_NAME,
                    description=check_run_title(execution_result=execution_result, quality=quality),
                    ref=branch,
                )
                ctx.set("check_run_id", result.get("id"))
                return {
                    "created": True,
                    "kind": "commit_status",
                    "state": state,
                    "check_run_id": result.get("id"),
                }

            # The checks API is not available to OAuth tokens, so an OAuth
            # integration is skipped rather than sent to a guaranteed 403.
            if integration.provider != "github_app":
                return {"created": False, "reason": "check runs require a GitHub App installation"}

            conclusion = check_run_conclusion(execution_result=execution_result, quality=quality)
            result = await create_check_run(
                ctx.require("token"),
                repository_full_name(repository.url),
                head_sha=str(head_sha),
                name=CHECK_RUN_NAME,
                conclusion=conclusion,
                output=compose_check_run_output(
                    branch=branch,
                    execution_result=execution_result,
                    quality=quality,
                    review_body=review_body(ctx),
                ),
            )
            ctx.set("check_run_id", result.get("id"))
            return {
                "created": True,
                "kind": "check_run",
                "conclusion": conclusion,
                "check_run_id": result.get("id"),
                "url": result.get("html_url"),
            }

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
            # Change set -> dependency graph -> impact -> which tests to run.
            PipelineStep(
                "impact",
                step_impact,
                restores=("impact", "selection", "strategy", "commit_sha", "selected_test_paths"),
            ),
            # Hands `persist` a live ORM instance, which JSONB cannot carry.
            PipelineStep("execute_tests", step_execute, ephemeral=True),
            PipelineStep("persist", step_persist, restores=("analysis_id", "created", "quality")),
            PipelineStep("publish_review", step_publish, restores=("comment_posted",)),
            # Optional: a repository whose installation lacks `checks: write`
            # records a failed step here, but the run — and the review already
            # posted — still count as a success.
            PipelineStep("publish_check", step_publish_check, optional=True, restores=("check_run_id",)),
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
                quality = context.get("quality") or {}
                delivery.status = "completed"
                delivery.result = {
                    "branch": branch,
                    "created_test_cases": context.get("created", 0),
                    "analysis_id": context.get("analysis_id"),
                    "execution": context.get("execution_result"),
                    "strategy": context.get("strategy"),
                    "risk_score": plan.risk_score,
                    "risk_band": plan.risk_band,
                    "quality_score": quality.get("score"),
                    "quality_band": quality.get("band"),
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


# Deliveries stuck in "processing" for longer than this are treated as belonging
# to a crashed worker and released back to the queue. Well above the sandbox
# timeout (15 min) so a legitimately long run is never reclaimed.
STALE_PROCESSING_SECONDS = 1800


async def release_stale_deliveries() -> int:
    """Reset long-stuck 'processing' deliveries to 'queued' so they are retried."""
    cutoff = datetime.now(timezone.utc) - timedelta(seconds=STALE_PROCESSING_SECONDS)
    async with SessionLocal() as session:
        stale = (
            await session.execute(
                select(WebhookDelivery)
                .where(WebhookDelivery.status == "processing", WebhookDelivery.updated_at < cutoff)
                .with_for_update(skip_locked=True)
            )
        ).scalars().all()
        for delivery in stale:
            delivery.status = "queued"
            delivery.error_message = "Released after being stuck in processing (worker presumed crashed)"
        await session.commit()
        return len(stale)


# -- Worker liveness -------------------------------------------------------


def worker_id() -> str:
    """Stable identity for this worker process; the supervisor sets the env."""
    return os.environ.get("QAUTOAI_WORKER_ID") or f"{socket.gethostname()}-{os.getpid()}"


def _sample_resources() -> tuple[float | None, float | None]:
    """(cpu_percent, memory_mb) via psutil if installed, else (None, None)."""
    try:
        import psutil  # optional dependency; absent -> honest nulls

        process = psutil.Process()
        return process.cpu_percent(interval=None), process.memory_info().rss / (1024 * 1024)
    except Exception:  # noqa: BLE001
        return None, None


_docker_state = {"available": None, "checked": 0.0}


def _docker_available() -> bool | None:
    """Whether `docker` responds, rechecked at most every 30s."""
    now = time.monotonic()
    if _docker_state["available"] is not None and now - _docker_state["checked"] < 30:
        return _docker_state["available"]
    available: bool | None
    if not shutil.which("docker"):
        available = False
    else:
        try:
            # `docker info` rather than `docker version`: the latter can hang on
            # some Docker Desktop builds. Generous timeout; runs at most every 30s.
            result = __import__("subprocess").run(
                ["docker", "info", "--format", "{{.ServerVersion}}"],
                capture_output=True, timeout=12,
            )
            available = result.returncode == 0
        except Exception:  # noqa: BLE001
            available = None
    _docker_state.update(available=available, checked=now)
    return available


class _WorkerState:
    def __init__(self) -> None:
        self.current_task: str | None = None
        self.jobs_processed = 0
        self.started_at = datetime.now(timezone.utc)


async def _heartbeat_loop(wid: str, state: _WorkerState, stop: asyncio.Event) -> None:
    hostname = socket.gethostname()
    pid = os.getpid()
    while not stop.is_set():
        cpu, memory = _sample_resources()
        try:
            async with SessionLocal() as session:
                await worker_registry.upsert_heartbeat(
                    session,
                    worker_id=wid,
                    hostname=hostname,
                    pid=pid,
                    status="running",
                    concurrency=1,
                    jobs_processed=state.jobs_processed,
                    current_task=state.current_task,
                    cpu_percent=cpu,
                    memory_mb=memory,
                    docker_available=_docker_available(),
                    started_at=state.started_at,
                )
        except Exception:  # noqa: BLE001 — a heartbeat failure must not kill the worker
            pass
        with contextlib.suppress(asyncio.TimeoutError):
            await asyncio.wait_for(stop.wait(), timeout=worker_registry.HEARTBEAT_INTERVAL_SECONDS)


async def _next_delivery() -> UUID | None:
    """Redis first, then DB recovery — resilient to Redis being unavailable."""
    try:
        delivery_id = await dequeue_webhook_delivery()
        if delivery_id:
            return delivery_id
    except Exception:  # noqa: BLE001 — Redis down: fall back to DB polling
        await asyncio.sleep(1)
    await release_stale_deliveries()
    return await recover_pending_delivery()


async def main() -> None:
    wid = worker_id()
    state = _WorkerState()
    stop = asyncio.Event()

    with contextlib.suppress(NotImplementedError):
        loop = asyncio.get_running_loop()
        for sig in (signal.SIGINT, getattr(signal, "SIGTERM", signal.SIGINT)):
            loop.add_signal_handler(sig, stop.set)

    heartbeat = asyncio.create_task(_heartbeat_loop(wid, state, stop))
    try:
        while not stop.is_set():
            delivery_id = await _next_delivery()
            if delivery_id:
                state.current_task = f"delivery {delivery_id}"
                try:
                    await process_delivery(delivery_id)
                finally:
                    state.jobs_processed += 1
                    state.current_task = None
    except (KeyboardInterrupt, asyncio.CancelledError):  # Windows Ctrl+C path
        pass
    finally:
        stop.set()
        heartbeat.cancel()
        with contextlib.suppress(Exception):
            await heartbeat
        with contextlib.suppress(Exception):
            async with SessionLocal() as session:
                await worker_registry.mark_stopped(session, wid)


if __name__ == "__main__":
    with contextlib.suppress(KeyboardInterrupt):
        asyncio.run(main())
