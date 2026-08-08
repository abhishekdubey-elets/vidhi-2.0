#!/usr/bin/env bash
# Provisions the dev environment after the container is created.
set -euo pipefail

WORKSPACE="/workspaces/vidhi-2.0"
VENV="/home/vscode/.venv"
cd "$WORKSPACE"

# Named volumes are created root-owned; hand them to the container user.
sudo chown -R vscode:vscode "$WORKSPACE/node_modules" "$WORKSPACE/.next"

if [ ! -f .env ]; then
  echo "==> Creating .env from .env.example"
  cp .env.example .env
fi

echo "==> Python environment"
if [ ! -x "$VENV/bin/python" ]; then
  python3 -m venv "$VENV"
fi
"$VENV/bin/pip" install --upgrade pip --quiet
"$VENV/bin/pip" install --quiet -r backend/requirements.txt
# pytest is not a runtime dependency, so it is not in backend/requirements.txt.
"$VENV/bin/pip" install --quiet "pytest==9.1.1"

echo "==> Node environment"
npm ci

echo "==> Applying database migrations"
if PYTHONPATH="$WORKSPACE/backend" "$VENV/bin/alembic" upgrade head; then
  echo "    migrations applied"
else
  echo "    WARNING: alembic upgrade head failed — run it manually once the database is reachable." >&2
fi

echo "==> Ready. Backend: uvicorn app.main:app --app-dir backend --reload | Frontend: npm run dev"
