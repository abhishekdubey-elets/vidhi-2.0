# Dev Container

A Linux dev environment for this repo: Python 3.13 + Node 22, with PostgreSQL 16
and Redis 7 attached. It is self-contained and does **not** reuse the root
`docker-compose.yml`, so it will not collide with `docker compose up` at the repo
root (nothing is published to host ports by compose here; VS Code forwards 3000
and 8000 on demand).

## Open it

- **VS Code**: Command Palette → *Dev Containers: Reopen in Container*
- **CLI**: `devcontainer up --workspace-folder .`

First build installs `backend/requirements.txt` into `/home/vscode/.venv`, runs
`npm ci`, and applies `alembic upgrade head`.

## Run things

```bash
uvicorn app.main:app --app-dir backend --reload   # API on :8000
npm run dev                                       # frontend on :3000
pytest backend/tests                              # PYTHONPATH is preset
```

`PYTHONPATH` is set to `/workspaces/vidhi-2.0/backend` and the venv is on `PATH`,
so `python -m app.cli` and `alembic` work from the repo root without a prefix.

## What is deliberately not shared with the host

`node_modules` and `.next` are named volumes rather than bind mounts. The repo is
checked out on Windows, and those directories contain platform-specific native
binaries (Next's SWC, esbuild) that would fail inside Linux. Run `npm install`
inside the container; the host copy stays untouched.

The database lives in the `devcontainer_postgres_data` volume, separate from the
root compose stack's `postgres_data`.

## Docker-in-the-container (off by default)

The QA worker's isolated Playwright runs shell out to Docker. That needs the host
Docker socket, which grants effective root on the host and undoes the isolation
this container provides — so it is not enabled. Everything else (API, frontend,
migrations, tests, non-isolated worker paths) works without it.

To opt in, add to `devcontainer.json`:

```json
"features": {
  "ghcr.io/devcontainers/features/docker-outside-of-docker:1": {}
}
```

and rebuild.

## Secrets

`.env` is gitignored and bind-mounted from the host, so your existing local
values carry over. If it is absent, `post-create.sh` seeds it from
`.env.example`; `QAUTOAI_JWT_SECRET`, `QAUTOAI_OPENAI_API_KEY`, and the
integration credentials still need real values. `QAUTOAI_DATABASE_URL` and
`QAUTOAI_REDIS_URL` are overridden by the container environment (which outranks
`.env` in pydantic-settings), so the `localhost` values in `.env` are ignored
inside the container.
