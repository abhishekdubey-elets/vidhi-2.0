# QAutoAI Feature Audit

This audit records the current implementation as of 2026-07-19. It is intentionally based on code, API routes, database models, and migrations, not planned product scope.

## Implemented

- Local email/password signup and login, JWT sessions, organization creation, RBAC dependencies, and authenticated project access.
- PostgreSQL schema and Alembic migrations for users, organizations, projects, input sources, test cases, executions, bugs, analyses, scans, workflows, reports, integrations, billing records, API keys, notifications, and logs.
- Project CRUD, test-case CRUD, execution CRUD, bug-report CRUD, workflow-pipeline CRUD, release-report CRUD, integration CRUD, and database-derived dashboard metrics APIs.
- Website URL scanning for same-origin HTML pages, navigation, forms, buttons, dropdowns, user-flow graph, application map, coverage map, and persisted scan results.
- OpenAPI JSON/YAML or URL import, persisted input sources, operation extraction, and persisted API, negative, validation, and authentication test-case generation.
- GitHub OAuth connection with signed callback state, encrypted server-side OAuth credentials, authenticated repository discovery, repository attachment and detachment, branch selection, source-tree indexing, route/component/API/test detection, recent commit and open-pull-request collection, and persisted draft test-case generation. Route detection supports file-based Next.js routes and React Router/configured client paths.
- OpenAI-backed natural-language test generation with structured-output validation, failed-provider audit rows, persisted AI analyses, and persisted draft test cases for selected QA categories and target frameworks.
- Login, signup, dashboard, scanner, API-testing, executions, release reports, settings, pull-request monitoring, and repository-analysis screens backed by authenticated FastAPI APIs and real database rows.
- Docker, Kubernetes manifests, CORS configuration, and backend importer/scanner/auth unit coverage.

## Incomplete Or Missing

- GitLab is intentionally marked **Coming soon** in the frontend while its customer rollout is gated. The backend includes OAuth, repository discovery and attachment, per-repository verified webhooks, durable delivery persistence, and queue-worker processing. GitHub App deliveries also queue a worker that performs an authenticated ephemeral clone, re-analysis, Playwright execution when a repository supplies a runnable suite, and PR comments. GitLab uses the same worker for merge-request comments. Production activation still requires the provider credentials, public HTTPS callback/webhook URLs, and a worker runtime with access to Playwright browser dependencies.
- External work-item integrations: Jira, Linear, Azure DevOps, Slack, Bitbucket, Sentry, Postman, and Figma.
- Secure file ingestion and S3-backed processing for PRDs, existing test suites, CSV/XLSX manual cases, images, and screen recordings.
- Production browser-execution workers, queues, cross-browser execution, artifact capture, visual comparison, accessibility/security/performance workers, and session replay.
- LLM-backed root-cause analysis, self-healing tests, and autonomous QA agents. Natural-language test generation is implemented through the configured OpenAI provider.
- The visual-regression screen now reads persisted screenshot artifacts and real diff scores from the API; screenshot capture and worker-backed baseline/current comparison remain missing. Workflow pipelines are persisted through the existing pipeline API; queue-backed pipeline execution remains missing. The shared shell has live project/account context.
- Subscription billing, audit-log APIs, API-key lifecycle APIs, notification delivery, internationalization, command palette behavior, CI/CD pipelines, and deployment hardening beyond the starter manifests.

## Completed In This Continuation

- Replaced the fabricated API-testing metrics and request matrix with a client backed by the existing authenticated OpenAPI-import API.
- The API-testing screen now supports an OpenAPI URL or pasted JSON/YAML, persists imported sources and generated tests, derives metrics from stored test cases, and has loading, error, success, and empty states.
- Added a dedicated `/repository-analysis` screen with real project, attached-repository, and branch selection. Repository analysis is no longer rendered in Settings.
- Replaced fabricated execution history, replay, and release-report content with authenticated, database-backed execution and release-report views. Empty worker/report data now renders explicit empty states.
- Replaced the fabricated workflow canvas with a database-backed pipeline-definition editor and saved-pipeline list. Queue-backed execution remains an explicit empty-state/TODO boundary.
- Replaced the generator's fabricated checkout suite with an OpenAI-backed, project-aware natural-language test-generation flow that persists input sources, AI analysis, and generated draft cases.
