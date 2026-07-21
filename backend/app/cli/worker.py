"""
`qautoai worker` — a supervisor for one or more QA worker processes.

Spawns `--concurrency` workers, each with a stable name, watches them, and
restarts any that crash (bounded, so a crash-loop doesn't spin forever). Ctrl+C
shuts them all down. Each worker writes its own heartbeat, so the Workers
dashboard shows liveness independently of this supervisor.

ASCII-only output so it renders on every terminal codepage.
"""

from __future__ import annotations

import argparse
import os
import signal
import subprocess
import sys
import time

from app.cli.dev import BACKEND_DIR, REPO_ROOT


def worker_names(prefix: str, concurrency: int) -> list[str]:
    """Stable per-worker identities, e.g. qa-worker-1 .. qa-worker-N."""
    return [f"{prefix}-{index + 1}" for index in range(max(1, concurrency))]


def build_worker_env(name: str) -> dict:
    env = os.environ.copy()
    env["QAUTOAI_WORKER_ID"] = name
    env["PYTHONPATH"] = str(BACKEND_DIR) + os.pathsep + env.get("PYTHONPATH", "")
    return env


def _log(message: str) -> None:
    print(f"[qautoai worker] {message}", flush=True)


def _spawn(name: str) -> subprocess.Popen:
    return subprocess.Popen(
        [sys.executable, "-m", "app.workers.qa_worker"], cwd=str(REPO_ROOT), env=build_worker_env(name)
    )


def run_workers(args) -> int:
    names = worker_names(args.name_prefix, args.concurrency)
    _log(f"starting {len(names)} worker(s): {', '.join(names)}")
    procs: dict[str, subprocess.Popen] = {name: _spawn(name) for name in names}
    restarts: dict[str, int] = {name: 0 for name in names}

    stop = {"flag": False}

    def _handle(_sig, _frame):
        stop["flag"] = True

    signal.signal(signal.SIGINT, _handle)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, _handle)

    _log("supervising. Press Ctrl+C to stop.")
    try:
        while not stop["flag"]:
            for name in names:
                proc = procs[name]
                if proc.poll() is None or stop["flag"]:
                    continue
                # The worker exited on its own; auto-restart within the budget.
                if restarts[name] < args.max_restarts:
                    restarts[name] += 1
                    _log(f"{name} exited (code {proc.returncode}); restarting (#{restarts[name]})")
                    procs[name] = _spawn(name)
                else:
                    _log(f"{name} exceeded {args.max_restarts} restarts; leaving it down")
            time.sleep(2)
    finally:
        _log("shutting down workers ...")
        for proc in procs.values():
            if proc.poll() is None:
                proc.terminate()
        deadline = time.monotonic() + 10
        for proc in procs.values():
            try:
                proc.wait(timeout=max(0.1, deadline - time.monotonic()))
            except Exception:  # noqa: BLE001
                proc.kill()
        _log("stopped.")
    return 0


def add_arguments(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--concurrency", type=int, default=1, help="number of worker processes (default 1)")
    parser.add_argument("--name-prefix", default="qa-worker", help="worker id prefix (default qa-worker)")
    parser.add_argument(
        "--max-restarts", type=int, default=50, help="max auto-restarts per worker before giving up (default 50)"
    )
