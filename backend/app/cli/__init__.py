"""QAutoAI command-line interface.

`python -m app.cli <command>` — or via the `qautoai` shim at the repo root.
Today the only command is `dev`; the dispatcher is structured so more can be
added (`worker`, `doctor`, ...) without changing callers.
"""

from __future__ import annotations

import argparse

from app.cli import dev, worker


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="qautoai", description="QAutoAI developer tooling")
    subparsers = parser.add_subparsers(dest="command", required=True)

    dev_parser = subparsers.add_parser(
        "dev",
        help="run the full local pipeline (API + worker + tunnel + auto webhook)",
        description="Bring up the API, worker and a public tunnel, then register the "
        "GitHub webhook on every connected repository automatically.",
    )
    dev.add_arguments(dev_parser)
    dev_parser.set_defaults(handler=dev.run_dev)

    worker_parser = subparsers.add_parser(
        "worker",
        help="supervise one or more QA worker processes (auto-restart, heartbeats)",
        description="Spawn and supervise QA workers; crashed workers are restarted.",
    )
    worker.add_arguments(worker_parser)
    worker_parser.set_defaults(handler=worker.run_workers)

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return int(args.handler(args) or 0)
