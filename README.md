# QAutoAI

QAutoAI is an AI-powered QA automation SaaS foundation for generating, executing, analyzing, repairing, and reporting QA workflows. The current implementation is intentionally production-data-first: product pages read through the backend API, API routes query PostgreSQL, and unimplemented automation workers are marked with TODO states instead of fabricated output.

## Production Data Rules

- No mock analytics, demo users, placeholder executions, hardcoded bug reports, or static test results are rendered.
- Application data must come from PostgreSQL through authenticated backend APIs.
- Empty databases produce empty states.
- AI generation, website scanning, visual diffing, browser execution workers, and billing-plan rendering remain TODO until real providers/workers are connected and persisted.
- Seed data is not executed automatically. No seed script is included.

## Stack

- Frontend: Next.js 15, React 19, TypeScript, Tailwind CSS, Framer Motion, React Flow
- Backend: FastAPI, SQLAlchemy async ORM, Alembic migrations, JWT auth, RBAC dependencies
- Data: PostgreSQL, Redis, RabbitMQ
- Infrastructure: Docker Compose, Kubernetes manifests, GitHub Actions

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
- `GET|POST /projects/{project_id}/website-scans`
- `POST /projects/{project_id}/scanner/website`
- `GET|POST /projects/{project_id}/workflow-pipelines`
- `GET|POST /projects/{project_id}/release-reports`
- `GET|POST /integrations`
- `GET /integrations/github/authorize`
- `GET /integrations/github/repositories`
- `GET|POST /projects/{project_id}/repositories`
- `POST /projects/{project_id}/repositories/github`
- `GET /projects/{project_id}/repositories/{repository_id}/github/branches`
- `GET|POST /projects/{project_id}/repositories/{repository_id}/analysis`
- `GET /projects/{project_id}/github/pull-requests`

Intentionally unimplemented endpoints return `501` with TODO detail:

- `POST /projects/{project_id}/ai/generate-tests`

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
- `/settings`

If the backend is down, auth is missing, no project exists, or no rows are present, the UI displays an explicit empty/error state.

## GitHub Integration

Create a GitHub OAuth App and configure its authorization callback URL as:

```text
http://localhost:8000/api/v1/integrations/github/callback
```

For a deployed environment, use that environment's public API URL instead. Set `QAUTOAI_GITHUB_OAUTH_CLIENT_ID`, `QAUTOAI_GITHUB_OAUTH_CLIENT_SECRET`, `QAUTOAI_GITHUB_OAUTH_CALLBACK_URL`, `QAUTOAI_FRONTEND_APP_URL`, and a unique `QAUTOAI_INTEGRATION_ENCRYPTION_KEY`. Generate the encryption key with:

```bash
python -c 'from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())'
```

Then log in as an organization admin or manager, open `/settings`, select **Connect GitHub**, authorize at GitHub, and attach an accessible repository to a project. OAuth tokens are never returned to the browser and are encrypted before storage. Select **Analyze** for an attached repository, choose a real GitHub branch, and index it to persist source-tree routes, components, API endpoints, existing tests, recent commits, and open pull requests. The analyzer can create deduplicated Playwright draft cases from detected routes and API endpoints. GitHub's OAuth web flow uses the configured callback and signed `state`; repository discovery uses the authenticated-user repositories API. [GitHub OAuth documentation](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps) and [repository API documentation](https://docs.github.com/en/rest/repos/repos?apiVersion=latest).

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
