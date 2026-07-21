"""Pure helpers behind `qautoai dev` — URL/plan logic, tested without spawning."""

from __future__ import annotations

import sys
from types import SimpleNamespace

from app.cli import build_parser, dev


def test_callback_url_appends_path_and_trims_slash():
    assert dev.webhook_callback_url("https://x.trycloudflare.com") == "https://x.trycloudflare.com/api/v1/webhooks/github"
    assert dev.webhook_callback_url("https://x.trycloudflare.com/") == "https://x.trycloudflare.com/api/v1/webhooks/github"


def test_detect_tunnel_prefers_cloudflared():
    assert dev.detect_tunnel_provider(which=lambda name: name if name in {"cloudflared", "ngrok"} else None) == "cloudflared"
    assert dev.detect_tunnel_provider(which=lambda name: name if name == "ngrok" else None) == "ngrok"
    assert dev.detect_tunnel_provider(which=lambda name: None) is None


def test_extract_cloudflared_url():
    text = "2026-07-21 INF |  https://calm-forest-1234.trycloudflare.com  |\nmore logs"
    assert dev.extract_cloudflared_url(text) == "https://calm-forest-1234.trycloudflare.com"
    assert dev.extract_cloudflared_url("no url here") is None


def test_extract_ngrok_url_picks_https():
    payload = {"tunnels": [{"public_url": "http://a.ngrok.io"}, {"public_url": "https://b.ngrok.io"}]}
    assert dev.extract_ngrok_url(payload) == "https://b.ngrok.io"
    assert dev.extract_ngrok_url({"tunnels": []}) is None
    assert dev.extract_ngrok_url({}) is None


def test_generated_secret_is_long_and_unique():
    a, b = dev.generate_webhook_secret(), dev.generate_webhook_secret()
    assert len(a) >= 32 and a != b


def _args(**over):
    base = dict(no_backend=False, no_worker=False, no_frontend=True, port=8000)
    base.update(over)
    return SimpleNamespace(**base)


def test_plan_components_builds_backend_and_worker():
    components = dev.plan_components(_args())
    names = [c.name for c in components]
    assert names == ["backend", "worker"]  # frontend disabled in _args

    backend = next(c for c in components if c.name == "backend")
    assert backend.argv[:2] == [sys.executable, "-m"]
    assert "uvicorn" in backend.argv and "app.main:app" in backend.argv
    assert str(backend.argv[backend.argv.index("--port") + 1]) == "8000"

    worker = next(c for c in components if c.name == "worker")
    assert worker.argv == [sys.executable, "-m", "app.workers.qa_worker"]
    assert "PYTHONPATH" in worker.env  # so `app` is importable in the child


def test_plan_components_respects_toggles():
    assert [c.name for c in dev.plan_components(_args(no_worker=True))] == ["backend"]
    assert [c.name for c in dev.plan_components(_args(no_backend=True))] == ["worker"]


def test_plan_includes_frontend_when_npm_present(monkeypatch):
    monkeypatch.setattr(dev.shutil, "which", lambda name: "/usr/bin/npm" if name == "npm" else None)
    names = [c.name for c in dev.plan_components(_args(no_frontend=False))]
    assert "frontend" in names


def test_parser_exposes_dev_command_and_flags():
    parser = build_parser()
    args = parser.parse_args(["dev", "--dry-run", "--no-tunnel", "--port", "9001"])
    assert args.command == "dev"
    assert args.dry_run is True and args.no_tunnel is True and args.port == 9001
    assert args.handler is dev.run_dev
