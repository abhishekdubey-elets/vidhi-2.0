# QAutoAI

QAutoAI is an AI-powered QA automation SaaS foundation for generating, executing, analyzing, repairing, and reporting QA workflows. The current implementation is intentionally production-data-first: product pages read through the backend API, API routes query PostgreSQL, and unimplemented automation workers are marked with TODO states instead of fabricated output.

## Production Data Rules

- No mock analytics, demo users, placeholder executions, hardcoded bug reports, or static test results are rendered.
- Application data must come from PostgreSQL through authenticated backend APIs.
- Empty databases produce empty states.
- Visual diffing, browser execution workers, and billing-plan rendering remain TODO until real providers/workers are connected and persisted.
- Seed data is not executed automatically. No seed script is included.

## Stack

- Frontend: Next.js 15, React 19, TypeScript, Tailwind CSS, Recharts, React Flow
- Backend: FastAPI, SQLAlchemy async ORM, Alembic migrations, JWT auth, RBAC dependencies
- Data: PostgreSQL, Redis, RabbitMQ
- Infrastructure: Docker Compose, Kubernetes manifests, GitHub Actions

## Frontend architecture

```
app/(app)/*          Product screens, one directory per route
components/ui/       Design-system primitives (button, card, dialog, table, toast, …)
components/shell/    Sidebar, top bar, command palette, activity panel
components/providers/ Theme and workspace (session + active project) context
lib/api/             Typed client: types.ts (wire shapes), client.ts (fetch + auth), endpoints.ts
lib/analytics.ts     Client-side aggregation of API records into trends
hooks/               use-query (SWR cache), use-data-table, use-hotkeys
data/navigation.ts   Sidebar sections and command-palette entries
```

Design tokens live in `app/globals.css` as HSL triplets and are surfaced through
`tailwind.config.ts`. Light and dark define the same token names, so components
never branch on theme. `ThemeProvider` writes the class onto `<html>` before
first paint via an inlined script.

`lib/api/endpoints.ts` is the single place that builds request URLs; screens call
typed functions and cache through `useQuery`. Because no list endpoint supports
`limit`/`offset`/sort/filter parameters, searching, sorting and paging are done
client-side in `hooks/use-data-table.ts` over the full fetched collection.

### Known API gaps surfaced in the UI

The following tables exist in the database but no route exposes them, so the
corresponding screens render an explicit "not wired up" state rather than
placeholder data: `notifications`, `api_keys`, `logs` (audit), `subscriptions`,
`invoices`, `videos`. There is also no `PUT`/`PATCH` anywhere in the API, so
nothing in the product offers an edit affordance it could not honour.

## Environment

Copy `.env.example` to `.env` and fill real values:

```bash
cp .env.example .env
```

The frontend server uses `QAUTOAI_API_TOKEN`, `QAUTOAI_ORGANIZATION_ID`, and optionally `QAUTOAI_PROJECT_ID` to read authenticated API data. These are server-side variables and must not use the `NEXT_PUBLIC_` prefix.

`QAUTOAI_JWT_SECRET` must be set to a strong value. In `QAUTOAI_ENVIRONMENT=production`, the backend rejects the default secret.

Users can also authenticate from `/login` and `/signup`. Signup creates a real user, organization, and admin membership in PostgreSQL; login exchanges stored credentials for a JWT session.

## Database

The schema is managed by Alembic:

```bash
PYTHONPATH=backend alembic upgrade head
```

The initial migration lives at `backend/alembic/versions/0001_initial_schema.py`. `docs/database-schema.sql` is only an operator note and does not initialize or seed the database.

## Backend

```bash
python3.13 -m venv .venv313
source .venv313/bin/activate
pip install -r backend/requirements.txt
PYTHONPATH=backend alembic upgrade head
uvicorn app.main:app --app-dir backend --reload
```

API base URL: `http://localhost:8000/api/v1`

Implemented API groups:

- `GET /health`
- `POST /auth/signup`
- `POST /auth/login`
- `GET /me`
- `GET /users`
- `GET /projects`
- `POST /projects`
- `GET /projects/{project_id}`
- `DELETE /projects/{project_id}`
- `GET /projects/{project_id}/dashboard`
- `GET|POST /projects/{project_id}/test-cases`
- `GET|POST /projects/{project_id}/input-sources`
- `POST /projects/{project_id}/openapi/import`
- `GET|POST /projects/{project_id}/executions`
- `GET|POST /projects/{project_id}/bug-reports`
- `GET /projects/{project_id}/ai-analysis`
- `POST /projects/{project_id}/ai/generate-tests`
- `GET|POST /projects/{project_id}/website-scans`
- `POST /projects/{project_id}/scanner/website`
- `GET|POST /projects/{project_id}/workflow-pipelines`
- `GET|POST /projects/{project_id}/release-reports`
- `GET|POST /integrations`
- `GET /integrations/github/authorize`
- `GET /integrations/github/repositories`
- `GET|POST /projects/{project_id}/repositories`
- `POST /projects/{project_id}/repositories/github`
- `DELETE /projects/{project_id}/repositories/{repository_id}`
- `GET /projects/{project_id}/repositories/{repository_id}/github/branches`
- `GET|POST /projects/{project_id}/repositories/{repository_id}/analysis`
- `GET /projects/{project_id}/github/pull-requests`

AI generation requires `QAUTOAI_OPENAI_API_KEY`; set `QAUTOAI_OPENAI_MODEL` to override the configured model. Generated cases, source metadata, and AI analysis are persisted to PostgreSQL.

## Frontend

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

Product routes fetch data from the backend:

- `/login`
- `/signup`
- `/dashboard`
- `/generator`
- `/scanner`
- `/executions`
- `/visual-regression`
- `/api-testing`
- `/workflow`
- `/reports`
- `/pull-requests`
- `/repository-analysis`
- `/settings`

If the backend is down, auth is missing, no project exists, or no rows are present, the UI displays an explicit empty/error state.

## GitHub Integration

QAutoAI supports an OAuth fallback, but the production SaaS integration is a QAutoAI-owned GitHub App. Create one GitHub App for the QAutoAI deployment, configure its **Setup URL** and **Webhook URL** as:

```text
https://api.example.com/api/v1/integrations/github-app/setup
https://api.example.com/api/v1/webhooks/github
```

Subscribe the App to `push` and `pull_request` events. Grant the App **Metadata: read**, **Contents: read**, and **Pull requests: write** permissions; add **Issues: write** if QAutoAI will create issue comments. Generate a private key and set `QAUTOAI_GITHUB_APP_ID`, `QAUTOAI_GITHUB_APP_SLUG`, `QAUTOAI_GITHUB_APP_PRIVATE_KEY`, `QAUTOAI_GITHUB_APP_WEBHOOK_SECRET`, `QAUTOAI_GITHUB_APP_INSTALL_REDIRECT_URL`, and `QAUTOAI_GITHUB_APP_SETUP_URL`. The redirect and setup URLs must use the deployed public API domain. Do not expose the private key or webhook secret through `NEXT_PUBLIC_` variables.

An organization admin or manager selects **Install GitHub App** from `/settings`, authorizes the App, and chooses the repositories to make available to QAutoAI. GitHub then redirects back to QAutoAI, which records the installation against that organization. The Settings repository selector lists only repositories granted to that installation. GitHub sends signed webhooks to the shared QAutoAI endpoint; QAutoAI validates `X-Hub-Signature-256`, deduplicates each delivery, and persists it before later QA processing.

For existing manual connections, create a GitHub OAuth App and configure its authorization callback URL as:

```text
http://localhost:8000/api/v1/integrations/github/callback
```

Set `QAUTOAI_GITHUB_OAUTH_CLIENT_ID`, `QAUTOAI_GITHUB_OAUTH_CLIENT_SECRET`, `QAUTOAI_GITHUB_OAUTH_CALLBACK_URL`, `QAUTOAI_FRONTEND_APP_URL`, and a unique `QAUTOAI_INTEGRATION_ENCRYPTION_KEY`. Generate the encryption key with:

```bash
python -c 'from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())'
```

OAuth tokens are never returned to the browser and are encrypted before storage. Select **Analyze** for an attached repository, choose a real GitHub branch, and index it to persist source-tree routes, components, API endpoints, existing tests, recent commits, and open pull requests. The analyzer can create deduplicated Playwright draft cases from detected routes and API endpoints. [GitHub Apps documentation](https://docs.github.com/en/apps/creating-github-apps), [webhook validation documentation](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries), and [OAuth documentation](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps).

## One-command local pipeline (`qautoai dev`)

Instead of hand-running the API, the worker and a tunnel, one command brings up
the whole event pipeline and wires the GitHub webhook automatically:

```bash
./qautoai dev            # macOS/Linux/Git Bash
./qautoai.ps1 dev        # Windows PowerShell
python -m app.cli dev    # from the repo root with PYTHONPATH=backend
```

It starts the API, the QA worker and the Next.js dev server, opens a public
tunnel (auto-detecting **cloudflared** or **ngrok**), points
`QAUTOAI_GITHUB_WEBHOOK_URL` at that tunnel, **creates/updates the webhook on
every connected repository**, prints the public callback URL, and opens the
dashboard. Ctrl+C tears it all down. If no tunnel tool is installed it still runs
everything locally and tells you the webhook is unreachable until you install one
or pass `--tunnel-url https://…`.

Useful flags: `--dry-run` (print the plan and the repos that would be registered,
then exit), `--no-webhook` (skip touching GitHub), `--no-tunnel`, `--no-frontend`,
`--no-worker`, `--tunnel-url URL`, `--port` / `--frontend-port`.

## Workers & queue (supervisor + dashboard)

Run one or more supervised workers with auto-restart and heartbeats:

```bash
./qautoai worker --concurrency 2     # or python -m app.cli worker --concurrency 2
```

The supervisor spawns N worker processes (`qa-worker-1`, `qa-worker-2`, …),
restarts any that crash, and shuts them all down on Ctrl+C. Each worker writes a
heartbeat every few seconds, so the **System → Workers** screen shows live status
(alive / stale / stopped), current task, jobs processed, Docker health and — when
`psutil` is installed — CPU and memory. The same screen shows the queue counted
straight from `webhook_deliveries`: queued, running, completed, failed, retried
and dead-letters. Read APIs: `GET /api/v1/system/workers`, `GET /api/v1/system/queue`.

The **System → Diagnostics** screen aggregates one real probe per subsystem the
pipeline depends on — database, Redis, Docker, the Playwright sandbox image, the
sandbox policy, GitHub, the webhook, workers, the queue and OpenAI — plus when
the last push, pull request and execution happened. Each row is green only when
its probe passed; if isolated runs cannot execute (e.g. Docker unreachable from
the worker), the page says so instead of implying health. API:
`GET /api/v1/system/diagnostics`.

## Continuous QA Worker

Run the `worker` service alongside the API and Redis. Signed GitHub App and GitLab webhook deliveries are persisted before being queued. The worker clones the affected branch into an ephemeral directory, persists a source analysis and deduplicated draft cases, runs a repository's Playwright tests when its lockfile and suite are available, and posts an actual PR or merge-request summary. The worker installs repository dependencies and Chromium on demand, so production deployments should provide enough network egress, disk, memory, and an isolated execution environment for untrusted repository code.

## GitLab Integration

GitLab is currently shown as **Coming soon** in the customer UI while the rollout is gated, but the provider backend is ready for activation. Create a GitLab OAuth application with `read_user` and `api` scopes. Set its redirect URL to `https://api.example.com/api/v1/integrations/gitlab/callback`, then configure `QAUTOAI_GITLAB_BASE_URL`, `QAUTOAI_GITLAB_OAUTH_CLIENT_ID`, `QAUTOAI_GITLAB_OAUTH_CLIENT_SECRET`, `QAUTOAI_GITLAB_OAUTH_CALLBACK_URL`, and `QAUTOAI_GITLAB_WEBHOOK_URL`. When a GitLab repository is attached through the API, QAutoAI creates a project webhook using an organization-specific secret; users do not create webhook tokens themselves.

## Docker

```bash
docker compose up --build
```

The API container runs `alembic upgrade head` before starting Uvicorn. Docker Compose requires real `QAUTOAI_JWT_SECRET`, `QAUTOAI_API_TOKEN`, and `QAUTOAI_ORGANIZATION_ID` environment variables.

## Verification

```bash
npm run typecheck
npm run build
PYTHONPATH=backend .venv313/bin/pytest backend/tests
PYTHONPATH=backend .venv313/bin/alembic history
```
