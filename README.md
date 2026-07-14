# QAutoAI

QAutoAI is an AI-powered QA automation SaaS platform for generating, executing, analyzing, repairing, and reporting software tests across web, API, visual, accessibility, security, and performance workflows.

## What is included

- Next.js 15, React 19, TypeScript, Tailwind CSS, Framer Motion, React Flow, Recharts UI
- FastAPI backend with typed contracts for AI generation, website scanning, execution, bug reporting, and release reports
- PostgreSQL schema for users, organizations, projects, repositories, test cases, executions, screenshots, videos, bug reports, AI analysis, notifications, billing, integrations, API keys, and logs
- Docker Compose with web, API, PostgreSQL, Redis, and RabbitMQ
- Kubernetes deployment examples
- GitHub Actions CI for frontend build/typecheck and backend tests
- Generated local hero asset at `public/images/qautoai-hero.png`

## Frontend

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

Key routes:

- `/` marketing site with hero, features, demo, testimonials, pricing, FAQ/blog/docs links
- `/dashboard` analytics command center
- `/generator` AI test case generator
- `/scanner` website scanner and coverage map
- `/executions` browser execution and replay
- `/visual-regression` screenshot diff reports
- `/api-testing` OpenAPI/Postman testing workspace
- `/workflow` React Flow pipeline builder
- `/reports` AI release report and root cause analysis
- `/settings` organization, roles, integrations, billing, API keys, audit controls

## Backend

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
uvicorn app.main:app --app-dir backend --reload
```

API base URL: `http://localhost:8000/api/v1`

Example endpoints:

- `POST /ai/generate-tests`
- `POST /scanner/website`
- `POST /executions`
- `POST /executions/{execution_id}/bug-report`
- `GET /reports/release/{release}`

## Infrastructure

```bash
docker compose up --build
```

The database schema is in `docs/database-schema.sql`. Kubernetes manifests live under `infra/k8s`.

## Production notes

Wire Clerk or Auth.js for authentication, Stripe for billing, S3 for artifacts, Redis/RabbitMQ for distributed queues, and Playwright/Selenium worker pods for execution. The UI and API contracts are structured to support multi-agent workers for generation, execution, bug triage, root cause analysis, visual regression, and report generation.
