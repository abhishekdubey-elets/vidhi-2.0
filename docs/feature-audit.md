# QAutoAI Feature Audit

Current as of **2026-07-21**. Based on code, API routes, database models and
migrations — not planned product scope. Where something is missing, the
specific route or worker it needs is named so the gap is actionable.

Verified at the time of writing: 13 product screens, 16 UI primitives, clean
`tsc --noEmit`, clean `next lint`. Backend: 139 tests pass against PostgreSQL
(132 without a database, which skips two integration modules). The autonomous
execution pipeline and the removal of the website scanner are recorded in §7.

---

## 1. Implemented and working

### Backend

- Email/password signup and login, JWT sessions, organization creation on
  signup, RBAC via `require_roles`, and org-scoped access on every route.
- PostgreSQL schema with 8 Alembic migrations covering users, organizations,
  memberships, projects, repositories, input sources, test cases, executions,
  screenshots, videos, bug reports, AI analyses, integrations, webhook
  deliveries, workflow pipelines, release reports, notifications, subscriptions,
  invoices, API keys, logs, and the execution-pipeline tables (commits, pull
  requests, execution plans/steps/logs/artifacts, coverage snapshots, quality
  scores, sandbox sessions, worker jobs). The `website_scans` table is retained
  for data safety though the scanner feature was removed (§7).
- Create/list for projects, test cases, executions, bug reports, workflow
  pipelines, release reports and integrations. Delete for projects and
  repositories. Dashboard metrics computed with SQL aggregates.
- Autonomous execution pipeline (§7): a webhook triggers a resumable, sandbox-
  isolated run that analyses the change set, selects the tests worth running,
  executes them, scores quality and posts a structured review back to the PR.
- OpenAPI 3 / Swagger 2 import from URL or pasted document, with a success,
  validation, negative and authentication case generated per operation.
- GitHub OAuth and GitHub App: signed callback state, encrypted credentials,
  repository discovery, attach/detach, branch listing, source-tree indexing
  (routes, components, API endpoints, existing tests, frameworks), recent
  commits, open pull requests, and deduplicated draft test-case generation.
- GitLab OAuth, repository discovery and attachment with per-project webhooks.
- OpenAI-backed natural-language test generation with structured-output
  validation and persisted analyses.
- Signature-verified inbound webhooks for GitHub and GitLab with duplicate
  suppression and durable delivery rows.

### Frontend

- Unified design system: HSL token set in `app/globals.css` with **light and
  dark** defining identical token names, surfaced through `tailwind.config.ts`.
  No component branches on theme. The theme class is applied before first paint
  via an inlined script, so there is no flash.
- Application shell: collapsible sidebar with project switcher, favourites and
  recents; top bar with breadcrumbs, quick-create, activity panel and account
  menu; **command palette** (`⌘K` / `Ctrl+K`) with subsequence matching over
  screens, projects and actions; `g`-then-key navigation.
- 13 product screens, all reading authenticated API data: Dashboard, Projects,
  AI Generator, API Testing, Repositories, Pull Requests, Pipelines (list and
  per-run timeline), Executions, Visual Regression, Release Reports, Workflow,
  Integrations, Settings.
- Shared data layer: typed client (`lib/api/`), stale-while-revalidate cache
  with in-flight dedupe and targeted invalidation (`hooks/use-query.ts`), and
  client-side search/sort/filter/paginate/select (`hooks/use-data-table.ts`).
- Client-derived analytics in `lib/analytics.ts` — execution trend, pass-rate
  trend, bug trend, failures by branch, browser distribution and a composite
  quality score. All aggregated from records the API genuinely returns, with the
  derivation surfaced in the UI.
- Accessibility: every interactive element carries an accessible name, skip link
  to `#main-content`, labelled landmarks, a single visible focus ring, and
  `prefers-reduced-motion` honoured globally.
- Performance: charts and both graph editors are code-split behind
  `next/dynamic`. Shared bundle 103 kB; pages 123–167 kB first load.

### Platform

- Docker Compose, Kubernetes manifests, CORS configuration.
- GitHub Actions CI running `typecheck`, `build`, backend `pytest` and
  `alembic history`.

---

## 2. Implemented but gated on configuration

These have working code paths and fail with a clear message rather than
silently. They need credentials, not development.

| Capability | Needs |
|---|---|
| AI test generation | `QAUTOAI_OPENAI_API_KEY`. Returns 503 when unset, surfaced as "AI provider not configured". |
| GitHub OAuth | Client ID, secret and callback URL. |
| GitHub App | All six of app ID, slug, private key, webhook secret, install redirect URL and setup URL — the config validator is all-or-nothing. |
| GitLab | Client ID, secret, plus **public HTTPS** callback and webhook URLs. Local placeholders are not reachable by GitLab. |
| Repository worker | A runtime with Playwright browser dependencies for the clone/analyse/execute path. |

---

## 3. Blocked on backend work

The database tables exist; nothing exposes them. Each screen states the missing
endpoint rather than rendering a plausible but empty shell.

| Area | Table | Missing route |
|---|---|---|
| Notifications | `notifications` | No route, and no `NotificationRead` schema. The top-bar panel composes a genuine activity feed from executions, pipeline runs, bugs and analyses instead. |
| API keys | `api_keys` | `GET/POST/DELETE /api-keys` |
| Audit log | `logs` | `GET /logs` |
| Billing | `subscriptions`, `invoices` | `GET /subscriptions`, `GET /invoices`, plus a payment provider. Stripe columns exist but nothing is wired. |
| Execution artifacts | `videos`, `screenshots` | `GET /executions/{id}/logs`, `GET /executions/{id}/screenshots`. Screenshots are project-scoped only, with no per-run filter. |
| Webhook deliveries | `webhook_deliveries` | Written and counted, but no list/detail route. |

Cross-cutting gaps:

- **No `PUT` or `PATCH` anywhere.** Nothing is editable after creation — not a
  test case's status, a bug's state, a project's name, a pipeline's `enabled`
  flag, a member's role, or a user's profile. The UI deliberately offers no edit
  affordance it could not honour.
- **No pagination on any list endpoint.** Every list is an unbounded
  `ORDER BY created_at DESC`. Searching, sorting and paging run client-side over
  the full response, which will degrade once `test_cases` grows — repository
  analysis alone can insert 120 rows per run.
- **No pipeline execution.** Pipelines are stored definitions with no run route
  and no link to an execution. Saving triggers nothing.
- **No team management.** `GET /users` returns members but not their roles, and
  there is no invite or role-change route.
- **No visual baseline pairing.** Screenshots carry a diff score but there is no
  baseline-versus-current relationship, so true visual regression is not
  possible yet.

---

## 4. Not started

- Work-item integrations: Jira, Linear, Azure DevOps, Slack, Bitbucket, Sentry,
  Postman, Figma.
- File ingestion and S3-backed processing for PRDs, existing suites, CSV/XLSX
  manual cases, images and screen recordings.
- Browser-execution workers, queues, cross-browser runs, artifact capture,
  accessibility/security/performance workers, session replay.
- LLM root-cause analysis, self-healing selectors, autonomous QA agents.
- Internationalization.
- **Frontend test coverage** — there is no test runner, no component tests and
  no end-to-end suite. CI covers typecheck, build and backend pytest only. This
  is the largest quality gap in the repository.

---

## 5. Changed in this continuation

### Frontend rebuild

Roughly 16,300 lines across 76 files. All existing backend behaviour preserved;
two screens added (`/projects`, `/integrations`).

- Built the design system, application shell, command palette, toast system,
  theming and shared data layer described in §1.
- Rebuilt all 13 screens on that foundation with loading, empty, error and
  not-configured states throughout.
- Replaced per-page `fetch` duplication with `lib/api/`; deleted the superseded
  `lib/api.ts` and `lib/auth-client.ts`.
- Code-split charts and graph editors: page first-load dropped from 260–290 kB
  to 123–167 kB.

### Bugs found and fixed

Frontend — five caught by review after the rebuild, one reported from the UI:

1. **Every data screen rendered blank.** `const blocked = <DataState … />` then
   `if (blocked && …)` — a JSX element is always truthy, so the guard collapsed
   and each page early-returned its heading with an empty body. Replaced with an
   `isBlocked()` predicate across all 13 screens.
2. **`invalidate()` never refetched.** Cache entries were dropped but nothing
   re-ran the fetch, leaving queries at `isLoading` permanently. Compounded by
   prefix matching: `keys.projects()` is `"projects"`, so creating a project
   wiped every `projects/{id}/…` key. Now boundary-matched and wired to refetch.
3. **Failed delete/detach reported success.** `remove.error` was read from the
   same render's closure, so a failed request still closed the dialog and fired
   a success toast.
4. **Workflow template desync.** Re-loading a template passed an identical
   object reference, so React bailed out and the canvas kept edits while the
   saved draft silently reset.
5. **Toast eviction stranded loading toasts**, whose later resolution became a
   no-op.
6. **Modal and command palette rendered off-centre.** A fill-mode `both`
   animation ending at `scale(1)` permanently overrode the `-translate-x-1/2
   -translate-y-1/2` centering utilities. Fixed with keyframes that carry the
   translate, and a `position` prop pairing placement with animation.

Backend — both with regression tests verified to fail against the original code:

7. **`GET /projects/{id}/screenshots` returned 500** for every row once the table
   was non-empty. `ScreenshotRead` declared `metadata: dict`, which under
   `from_attributes` resolves to SQLAlchemy's `Base.metadata` rather than the
   JSONB column. Fixed with the `serialization_alias` pattern already used by
   `ProjectInputSourceRead`. Audited: no other response schema has this flaw.
8. **`GET /projects/{id}/github/pull-requests` could 500** when a pull request
   carried neither timestamp, putting `None` in the sort key. Replaced with an
   epoch-float key that also normalises naive datetimes, since mixing naive and
   aware values raises the same error.

### Content accuracy

Removed fabricated claims from the marketing surface: invented performance
figures ("80%+ manual QA reduction", "312 tests in 6m 18s"), an invented customer
testimonial, and advertised capabilities with no backend (OCR, computer vision,
Figma, Jira, Jenkins, self-healing selectors, session replay). Pricing tiers were
left as-is — a business decision, not fabricated data, though note there is no
billing backend behind them.

---

## 6. Recommended next steps

Ordered by value per unit of effort.

1. **Add a frontend test runner.** Vitest plus Testing Library, and a smoke suite
   over the data layer. Four of the six frontend bugs above were logic errors in
   `hooks/` and `components/ui/` that a handful of unit tests would have caught
   before review.
2. **Add `PATCH` routes** for test cases, bug reports and pipelines. The single
   biggest unlock — it turns several read-only screens into working tools.
3. **Add pagination** (`limit`/`offset` or cursor) to `test-cases`, `executions`
   and `screenshots` before data volume makes the client-side approach painful.
4. **Build the execution worker.** Executions, screenshots and bug reports all
   have schemas and UI waiting on real run data.
5. **Expose per-execution logs and screenshots**, which makes the execution
   drawer genuinely useful.
6. **Then** billing, API keys and audit log — self-contained CRUD over tables
   that already exist.

---

## 7. Autonomous pipeline and scanner removal (this continuation)

### The pipeline is now end-to-end

A webhook delivery is processed by `qa_worker.process_delivery` as a resumable,
recorded `ExecutionPlan` of eight steps: authenticate, clone, analyze, **impact**,
execute, persist, publish, cleanup. Each step is an `ExecutionStep` row; a retry
resumes rather than restarting, with ephemeral steps (token, clone) re-running and
completed steps rehydrated from their stored output.

The three analysis engines that previously existed but were never called are now
wired into the `impact` step:

- **Change set** comes from the webhook payload for pushes (per-commit
  `added`/`modified`/`removed`) and from a git diff against the base branch for
  pull requests. When it cannot be determined, the run falls back to the full
  suite rather than guessing.
- **`dependency_graph`** is built from the checkout's real imports;
  **`impact_analysis`** classifies each changed file, walks dependents, and scores
  regression risk with evidence; **`test_selection`** picks the tests worth
  running and lists coverage gaps. All three are persisted on the plan
  (`impact`, `dependency_graph`, `selection`, `strategy`, `risk_score`,
  `risk_band`, `commit_sha`) and surfaced in the UI.
- **Execution** runs only the selected subset when the strategy is targeted,
  intersected with the specs Playwright can actually run; it never narrows to
  nothing.

### The four gaps closed

- **Generates missing tests from coverage gaps** — `generated_test_cases_for_gaps`
  turns each impacted-but-untested module into a traceable draft case, alongside
  the existing route/endpoint drafts.
- **Measures quality** — `services/quality_score.py` composes a 0–100 score from
  real signals only (test pass rate, coverage gaps, change risk) as a weighted
  mean over *available* components. A run that executed no tests cannot earn the
  top band, and says so.
- **Posts an AI review** — `services/pr_review.py` replaces the former one-line
  comment with a structured, multi-section review assembled entirely from the
  run's outputs (impact, selection, execution, quality, drafts created). It
  degrades honestly when a section has no data.
- **Updates dashboards** — the dashboard's latest-run card and activity feed read
  pipeline runs; the per-run screen gains an **Analysis** tab rendering the impact
  concerns, test selection, coverage gaps and the quality-score breakdown, backed
  by a new `quality` field on the plan-detail API.

New backend tests: `test_quality_score.py`, `test_pr_review.py`, expanded
`test_repository_analyzer.py` and `test_qa_worker.py` (webhook parsing, source
reading). No schema was changed to close these gaps — the pipeline tables added
earlier already carried the columns.

### Website scanner removed

Removed at the user's request. Deleted the scanner page, API route, crawler
service and its tests; stripped every import and navigation/shell reference;
replaced the dashboard "latest scan" card and the activity feed's scan entries
with pipeline-run data; and removed the coverage-trend chart and analytics. The
`website_scans` table and its migration are **kept** — dropping them would destroy
data irreversibly, and that is a decision to make explicitly, not a side effect of
removing a feature.
