# QAutoAI Feature Audit

This audit records the current implementation as of 2026-07-19. It is intentionally based on code, API routes, database models, and migrations, not planned product scope.

## Implemented

- Local email/password signup and login, JWT sessions, organization creation, RBAC dependencies, and authenticated project access.
- PostgreSQL schema and Alembic migrations for users, organizations, projects, input sources, test cases, executions, bugs, analyses, scans, workflows, reports, integrations, billing records, API keys, notifications, and logs.
- Project CRUD, test-case CRUD, execution CRUD, bug-report CRUD, workflow-pipeline CRUD, release-report CRUD, integration CRUD, and database-derived dashboard metrics APIs.
- Website URL scanning for same-origin HTML pages, navigation, forms, buttons, dropdowns, user-flow graph, application map, coverage map, and persisted scan results.
- OpenAPI JSON/YAML or URL import, persisted input sources, operation extraction, and persisted API, negative, validation, and authentication test-case generation.
- GitHub OAuth connection with signed callback state, encrypted server-side OAuth credentials, authenticated repository discovery, repository attachment, branch selection, source-tree indexing, route/component/API/test detection, recent commit and open-pull-request collection, and persisted draft test-case generation.
- Login, signup, scanner, and API-testing screens backed by the authenticated FastAPI API and real database rows.
- Docker, Kubernetes manifests, CORS configuration, and backend importer/scanner/auth unit coverage.

## Incomplete Or Missing

- GitLab OAuth, repository cloning, commit or pull-request webhooks, and continuous change automation. GitHub repository indexing is implemented; repository webhooks, PR comments, and automatic re-analysis after a push are not.
- External work-item integrations: Jira, Linear, Azure DevOps, Slack, Bitbucket, Sentry, Postman, and Figma.
- Secure file ingestion and S3-backed processing for PRDs, existing test suites, CSV/XLSX manual cases, images, and screen recordings.
- Production browser-execution workers, queues, cross-browser execution, artifact capture, visual comparison, accessibility/security/performance workers, and session replay.
- An approved LLM-provider workflow for natural-language test generation, root-cause analysis, self-healing tests, and autonomous QA agents. The existing generation endpoint intentionally returns `501` until that provider and persistence workflow are configured.
- Dashboard, generator, workflow, reports, visual-regression, settings, and execution pages still contain legacy static UI content that must be converted to API-backed screens. The shared shell also requires live project/account context.
- Subscription billing, audit-log APIs, API-key lifecycle APIs, notification delivery, internationalization, command palette behavior, CI/CD pipelines, and deployment hardening beyond the starter manifests.

## Completed In This Continuation

- Replaced the fabricated API-testing metrics and request matrix with a client backed by the existing authenticated OpenAPI-import API.
- The API-testing screen now supports an OpenAPI URL or pasted JSON/YAML, persists imported sources and generated tests, derives metrics from stored test cases, and has loading, error, success, and empty states.
