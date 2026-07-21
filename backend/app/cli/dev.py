"""
`qautoai dev` — bring up the whole local pipeline with one command.

Starts the API, the worker and (when available) a public tunnel, points the
GitHub webhook at that tunnel, registers/updates the webhook on every connected
repository, prints the public callback URL, and opens the dashboard. Ctrl+C
tears everything down cleanly.

The goal is that a developer never hand-runs uvicorn, the worker and ngrok, nor
hand-configures a webhook — the same automation the product promises in
production, made real locally.

Output is deliberately ASCII-only so it renders on every terminal codepage.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import secrets
import shutil
import signal
import subprocess
import sys
import time
import urllib.request
import webbrowser
from dataclasses import dataclass, field
from pathlib import Path

# dev.py -> app/cli -> app -> backend -> repo root
BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = BACKEND_DIR.parent
WEBHOOK_PATH = "/api/v1/webhooks/github"
TUNNEL_PROVIDERS = ("cloudflared", "ngrok")


# -- Pure helpers (unit tested) -------------------------------------------


def webhook_callback_url(base_url: str) -> str:
    """The public URL GitHub should post to, from a tunnel/base URL."""
    return base_url.rstrip("/") + WEBHOOK_PATH


def detect_tunnel_provider(which=shutil.which) -> str | None:
    """First installed tunnel provider, preferring cloudflared (no auth needed)."""
    for provider in TUNNEL_PROVIDERS:
        if which(provider):
            return provider
    return None


def extract_cloudflared_url(text: str) -> str | None:
    match = re.search(r"https://[a-z0-9][a-z0-9-]*\.trycloudflare\.com", text)
    return match.group(0) if match else None


def extract_ngrok_url(payload: dict) -> str | None:
    for tunnel in payload.get("tunnels", []) if isinstance(payload, dict) else []:
        url = tunnel.get("public_url", "") if isinstance(tunnel, dict) else ""
        if isinstance(url, str) and url.startswith("https://"):
            return url
    return None


def generate_webhook_secret() -> str:
    return secrets.token_hex(32)


@dataclass
class Component:
    name: str
    argv: list[str]
    cwd: Path
    env: dict = field(default_factory=dict)


def plan_components(args) -> list[Component]:
    """Which processes `dev` will start, with correct argv/cwd/env."""
    components: list[Component] = []
    if not args.no_backend:
        components.append(
            Component(
                "backend",
                [sys.executable, "-m", "uvicorn", "app.main:app", "--app-dir", "backend",
                 "--host", "127.0.0.1", "--port", str(args.port)],
                REPO_ROOT,
            )
        )
    if not args.no_worker:
        components.append(
            Component(
                "worker",
                [sys.executable, "-m", "app.workers.qa_worker"],
                REPO_ROOT,
                {"PYTHONPATH": str(BACKEND_DIR) + os.pathsep + os.environ.get("PYTHONPATH", "")},
            )
        )
    if not args.no_frontend:
        npm = shutil.which("npm")
        if npm:
            # A .cmd shim on Windows must run through cmd.exe.
            argv = ["cmd", "/c", "npm", "run", "dev"] if os.name == "nt" else [npm, "run", "dev"]
            components.append(Component("frontend", argv, REPO_ROOT))
    return components


# -- Tunnel ----------------------------------------------------------------


def start_tunnel(provider: str, port: int, *, timeout: float = 25.0) -> tuple[subprocess.Popen, str]:
    """Start the tunnel and return (process, public_url). Raises on timeout."""
    if provider == "cloudflared":
        proc = subprocess.Popen(
            ["cloudflared", "tunnel", "--url", f"http://localhost:{port}"],
            cwd=REPO_ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1,
        )
        deadline = time.monotonic() + timeout
        buffer = ""
        while time.monotonic() < deadline:
            line = proc.stdout.readline() if proc.stdout else ""
            if not line and proc.poll() is not None:
                break
            buffer += line
            url = extract_cloudflared_url(buffer)
            if url:
                return proc, url
        proc.terminate()
        raise RuntimeError("cloudflared did not report a public URL in time")

    # ngrok: it exposes a local API listing the tunnels.
    proc = subprocess.Popen(
        ["ngrok", "http", str(port), "--log", "stdout"],
        cwd=REPO_ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen("http://127.0.0.1:4040/api/tunnels", timeout=2) as response:
                url = extract_ngrok_url(json.loads(response.read()))
                if url:
                    return proc, url
        except Exception:  # noqa: BLE001 — ngrok API not up yet
            pass
        time.sleep(0.5)
    proc.terminate()
    raise RuntimeError("ngrok did not report a public URL in time")


# -- Webhook registration (reuses the manager) -----------------------------


async def register_webhooks(dry_run: bool = False) -> list[dict]:
    """
    Register/update the managed webhook on every connected GitHub repository,
    using the callback URL now present in the environment. Returns one summary
    dict per repository. `dry_run` only lists what would be done.
    """
    from sqlalchemy import select

    from app.core.config import get_settings
    from app.db.models import Integration, Project, Repository
    from app.db.session import SessionLocal
    from app.services import webhook_manager
    from app.workers.qa_worker import access_token

    get_settings.cache_clear()  # pick up the callback URL / secret just set
    results: list[dict] = []
    async with SessionLocal() as session:
        repositories = (await session.execute(select(Repository))).scalars().all()
        for repository in repositories:
            entry = {"repository": repository.url, "provider": repository.provider}
            if repository.provider != "github":
                results.append({**entry, "action": "skipped", "detail": "not a GitHub repository"})
                continue
            if dry_run:
                results.append({**entry, "action": "would register"})
                continue
            try:
                project = await session.get(Project, repository.project_id)
                integration = (
                    await session.execute(
                        select(Integration).where(
                            Integration.organization_id == project.organization_id,
                            Integration.provider.in_(("github", "github_app")),
                        )
                    )
                ).scalars().first()
                if integration is None:
                    results.append({**entry, "action": "failed", "detail": "no GitHub integration for this org"})
                    continue
                token = await access_token(integration)
                state = await webhook_manager.ensure_webhook(session, repository, token)
                results.append({
                    **entry,
                    "action": "error" if state.get("last_error") else "registered",
                    "hook_id": state.get("hook_id"),
                    "triggers": state.get("triggers"),
                    "detail": state.get("last_error"),
                })
            except Exception as exc:  # noqa: BLE001 — report per-repo, keep going
                results.append({**entry, "action": "failed", "detail": str(exc)})
    return results


# -- Orchestration ---------------------------------------------------------


def _log(message: str) -> None:
    print(f"[qautoai dev] {message}", flush=True)


def _wait_for_health(port: int, timeout: float = 40.0) -> bool:
    deadline = time.monotonic() + timeout
    url = f"http://127.0.0.1:{port}{'/api/v1/health'}"
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=2) as response:
                if response.status == 200:
                    return True
        except Exception:  # noqa: BLE001
            time.sleep(0.5)
    return False


def _terminate(procs: list[tuple[str, subprocess.Popen]], tunnel: subprocess.Popen | None) -> None:
    for name, proc in [*procs, ("tunnel", tunnel) if tunnel else ("", None)]:
        if proc is None:
            continue
        if proc.poll() is None:
            proc.terminate()
    deadline = time.monotonic() + 8
    for _, proc in [*procs, ("tunnel", tunnel) if tunnel else ("", None)]:
        if proc is None:
            continue
        try:
            proc.wait(timeout=max(0.1, deadline - time.monotonic()))
        except Exception:  # noqa: BLE001
            proc.kill()


def _resolve_base_url(args) -> tuple[str, str | None, subprocess.Popen | None]:
    """Return (base_url, provider, tunnel_process)."""
    if args.tunnel_url:
        return args.tunnel_url, "external", None
    if args.no_tunnel:
        return f"http://localhost:{args.port}", None, None
    provider = detect_tunnel_provider()
    if provider is None:
        return f"http://localhost:{args.port}", None, None
    _log(f"starting {provider} tunnel ...")
    proc, url = start_tunnel(provider, args.port)
    return url, provider, proc


def run_dev(args) -> int:
    # Standalone webhook secret — not the GitHub App's, which is validated
    # all-or-nothing. Reuse whatever is already configured for the receiver.
    existing_secret = os.environ.get("QAUTOAI_GITHUB_WEBHOOK_SECRET") or os.environ.get(
        "QAUTOAI_GITHUB_APP_WEBHOOK_SECRET"
    )
    secret = existing_secret or generate_webhook_secret()

    tunnel_proc: subprocess.Popen | None = None
    try:
        base_url, provider, tunnel_proc = _resolve_base_url(args)
    except RuntimeError as exc:
        _log(f"tunnel error: {exc}")
        base_url, provider = f"http://localhost:{args.port}", None

    callback = webhook_callback_url(base_url)
    reachable = provider is not None
    # Children and in-process registration must all agree on URL + secret.
    os.environ["QAUTOAI_GITHUB_WEBHOOK_URL"] = callback
    os.environ["QAUTOAI_GITHUB_WEBHOOK_SECRET"] = secret

    components = plan_components(args)

    if args.dry_run:
        _print_plan(components, provider, callback, secret, generated=not existing_secret)
        try:
            import asyncio

            results = asyncio.run(register_webhooks(dry_run=True))
            _print_webhook_results(results)
        except Exception as exc:  # noqa: BLE001
            _log(f"(could not list repositories: {exc})")
        if tunnel_proc:
            tunnel_proc.terminate()
        return 0

    child_env = os.environ.copy()
    procs: list[tuple[str, subprocess.Popen]] = []
    for component in components:
        _log(f"starting {component.name} ...")
        procs.append((component.name, subprocess.Popen(component.argv, cwd=str(component.cwd), env={**child_env, **component.env})))

    healthy = True
    if not args.no_backend:
        _log("waiting for the API to become healthy ...")
        healthy = _wait_for_health(args.port)
        if not healthy:
            _log("WARNING: the API did not become healthy — check the port is free and the log above")

    results: list[dict] = []
    if args.no_webhook:
        _log("skipping webhook registration (--no-webhook)")
    else:
        try:
            import asyncio

            results = asyncio.run(register_webhooks(dry_run=False))
        except Exception as exc:  # noqa: BLE001
            _log(f"webhook registration error: {exc}")

    _print_ready(callback, provider, reachable, results, secret, generated=not existing_secret, healthy=healthy)

    if not args.no_frontend and not args.no_open:
        try:
            webbrowser.open(f"http://localhost:{args.frontend_port}")
        except Exception:  # noqa: BLE001
            pass

    stop = {"flag": False}

    def _handle(_sig, _frame):
        stop["flag"] = True

    signal.signal(signal.SIGINT, _handle)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, _handle)

    _log("running. Press Ctrl+C to stop everything.")
    try:
        while not stop["flag"]:
            for name, proc in procs:
                if proc.poll() is not None:
                    _log(f"{name} exited (code {proc.returncode}); shutting down")
                    stop["flag"] = True
                    break
            time.sleep(1)
    finally:
        _log("shutting down ...")
        _terminate(procs, tunnel_proc)
        _log("stopped.")
    return 0


# -- Printing --------------------------------------------------------------


def _print_plan(components, provider, callback, secret, *, generated) -> None:
    print("\n  qautoai dev - plan (dry run)\n" + "  " + "-" * 40)
    print(f"  tunnel provider : {provider or 'none (localhost only; webhooks will be Unreachable)'}")
    print(f"  callback URL    : {callback}")
    print(f"  webhook secret  : {'generated for this session' if generated else 'from environment'} ({secret[:6]}...)")
    print("  components      :")
    for component in components:
        print(f"    - {component.name}: {' '.join(component.argv)}")
    if not components:
        print("    (none)")


def _print_webhook_results(results) -> None:
    print("  repositories    :")
    if not results:
        print("    (none connected)")
    for row in results:
        detail = f" - {row['detail']}" if row.get("detail") else ""
        print(f"    - {row['repository']}: {row['action']}{detail}")
    print()


def _print_ready(callback, provider, reachable, results, secret, *, generated, healthy=True) -> None:
    print("\n  " + "=" * 50)
    print("  QAutoAI dev environment is up" if healthy else "  QAutoAI dev environment started (API NOT healthy)")
    print("  " + "=" * 50)
    print(f"  Public callback URL : {callback}")
    if not reachable:
        print("  NOTE: no public tunnel is active, so GitHub cannot reach this")
        print("        URL. Install cloudflared or ngrok, or pass --tunnel-url,")
        print("        for real webhook delivery.")
    if generated:
        print(f"  Webhook secret      : generated for this session ({secret[:6]}...)")
    _print_webhook_results(results)


def add_arguments(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--port", type=int, default=8000, help="API port (default 8000)")
    parser.add_argument("--frontend-port", type=int, default=3000, help="frontend port to open (default 3000)")
    parser.add_argument("--tunnel-url", help="use an already-running public tunnel URL instead of starting one")
    parser.add_argument("--no-tunnel", action="store_true", help="do not start a tunnel (localhost only)")
    parser.add_argument("--no-frontend", action="store_true", help="do not start the Next.js dev server")
    parser.add_argument("--no-worker", action="store_true", help="do not start the QA worker")
    parser.add_argument("--no-backend", action="store_true", help="do not start the API")
    parser.add_argument("--no-open", action="store_true", help="do not open the dashboard in a browser")
    parser.add_argument("--no-webhook", action="store_true", help="do not create or update any GitHub webhook")
    parser.add_argument("--dry-run", action="store_true", help="print the plan and the repositories that would be registered, then exit")
