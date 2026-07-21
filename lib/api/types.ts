/**
 * Wire types for the QAutoAI backend (`/api/v1`).
 *
 * These mirror the Pydantic schemas in `backend/app/models/schemas.py` exactly.
 * Where the backend serialises under an alias (`metadata_json` →
 * `metadata`) the alias is what appears here, because that is what arrives on
 * the wire.
 */

export type UUID = string;
export type ISODateTime = string;

/* -- System: workers & queue --------------------------------------------- */

export type Worker = {
  worker_id: string;
  hostname: string | null;
  pid: number | null;
  status: string;
  /** alive | stale | stopped */
  liveness: "alive" | "stale" | "stopped";
  concurrency: number;
  jobs_processed: number;
  current_task: string | null;
  cpu_percent: number | null;
  memory_mb: number | null;
  docker_available: boolean | null;
  detail: string | null;
  started_at: ISODateTime | null;
  last_heartbeat_at: ISODateTime | null;
  heartbeat_age_seconds: number | null;
};

export type WorkersSummary = {
  total: number;
  alive: number;
  stale: number;
  stopped: number;
  workers: Worker[];
};

export type QueueMetrics = {
  queued: number;
  running: number;
  completed: number;
  failed: number;
  retried: number;
  dead_letters: number;
  total: number;
  by_status: Record<string, number>;
};

export type DiagnosticStatus = "ok" | "warn" | "error" | "unknown";

export type DiagnosticCheck = {
  key: string;
  label: string;
  status: DiagnosticStatus;
  detail: string;
  value: string | null;
};

export type DiagnosticsReport = {
  status: DiagnosticStatus;
  checks: DiagnosticCheck[];
  last_activity: {
    last_push: ISODateTime | null;
    last_pull_request: ISODateTime | null;
    last_execution: ISODateTime | null;
  };
};

/* -- Identity ------------------------------------------------------------- */

export type User = {
  id: UUID;
  email: string;
  name: string | null;
  avatar_url: string | null;
  disabled: boolean;
  created_at: ISODateTime;
};

export type Organization = {
  id: UUID;
  name: string;
  slug: string;
  plan: string;
  created_at: ISODateTime;
};

export type AuthResponse = {
  access_token: string;
  token_type: string;
  expires_at: ISODateTime;
  user: User;
  organization: Organization;
  role: string;
};

/** Roles the backend's `require_roles` guards recognise. */
export type Role = "admin" | "manager" | "qa_engineer" | "developer";

/* -- Projects ------------------------------------------------------------- */

export type Project = {
  id: UUID;
  organization_id: UUID;
  name: string;
  base_url: string | null;
  description: string | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
};

export type ProjectCreate = {
  name: string;
  base_url?: string | null;
  description?: string | null;
};

/**
 * Lifetime aggregates. The backend computes these with three SQL aggregates and
 * exposes no time window — every field is cumulative across all executions.
 */
export type DashboardMetrics = {
  total_test_cases: number;
  active_test_cases: number;
  total_executions: number;
  total_executed_tests: number;
  passed_tests: number;
  failed_tests: number;
  pass_rate: number | null;
  total_duration_seconds: number;
  total_bug_reports: number;
  open_bug_reports: number;
};

/* -- Test cases ----------------------------------------------------------- */

export type TestCase = {
  id: UUID;
  project_id: UUID;
  title: string;
  framework: string;
  category: string;
  priority: string;
  status: string;
  code: string | null;
  source_trace: Record<string, unknown>;
  created_at: ISODateTime;
  updated_at: ISODateTime;
};

export type TestCaseCreate = {
  title: string;
  framework: string;
  category: string;
  priority: string;
  status?: string;
  code?: string | null;
  source_trace?: Record<string, unknown>;
};

/* -- Input sources -------------------------------------------------------- */

export type ProjectInputSource = {
  id: UUID;
  project_id: UUID;
  source_type: string;
  name: string;
  uri: string | null;
  status: string;
  /** Serialised from `metadata_json` under this alias. */
  metadata: Record<string, unknown>;
  error_message: string | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
};

/* -- Executions ----------------------------------------------------------- */

export type Execution = {
  id: UUID;
  project_id: UUID;
  status: string;
  total_tests: number;
  passed_tests: number;
  failed_tests: number;
  skipped_tests: number;
  duration_seconds: number;
  branch: string | null;
  commit_sha: string | null;
  browsers: string[];
  created_at: ISODateTime;
  updated_at: ISODateTime;
};

export type ExecutionCreate = {
  status: string;
  total_tests?: number;
  passed_tests?: number;
  failed_tests?: number;
  skipped_tests?: number;
  duration_seconds?: number;
  branch?: string | null;
  commit_sha?: string | null;
  browsers?: string[];
};

export type Screenshot = {
  id: UUID;
  execution_id: UUID;
  storage_url: string;
  diff_score: number | null;
  metadata: Record<string, unknown>;
  created_at: ISODateTime;
  updated_at: ISODateTime;
};

/* -- Bug reports ---------------------------------------------------------- */

export type BugReport = {
  id: UUID;
  project_id: UUID;
  execution_id: UUID | null;
  title: string;
  severity: string;
  priority: string;
  status: string;
  expected_result: string | null;
  actual_result: string | null;
  steps_to_reproduce: string[];
  artifacts: Record<string, unknown>;
  created_at: ISODateTime;
  updated_at: ISODateTime;
};

export type BugReportCreate = {
  execution_id?: UUID | null;
  title: string;
  severity: string;
  priority: string;
  status?: string;
  expected_result?: string | null;
  actual_result?: string | null;
  steps_to_reproduce?: string[];
  artifacts?: Record<string, unknown>;
};

/* -- AI ------------------------------------------------------------------- */

export type AIAnalysis = {
  id: UUID;
  project_id: UUID | null;
  kind: string;
  input_ref: string | null;
  output: Record<string, unknown>;
  created_at: ISODateTime;
  updated_at: ISODateTime;
};

export type AITestGenerationRequest = {
  context: string;
  source_name?: string;
  framework?: string;
  categories?: string[];
};

export type AITestGenerationResult = {
  input_source: ProjectInputSource;
  analysis: AIAnalysis;
  created_test_cases: TestCase[];
};

/** `AIAnalysis.output` when `kind === "ai_test_generation"`. */
export type AIGenerationOutput = {
  summary?: string;
  categories?: string[];
  framework?: string;
  test_case_count?: number;
};

/** `TestCase.source_trace` when the case came from AI generation. */
export type AISourceTrace = {
  kind?: string;
  rationale?: string;
  expected_result?: string;
  input_source_id?: string;
};

/* -- OpenAPI import ------------------------------------------------------- */

export type OpenAPIImportRequest = {
  url?: string | null;
  content?: string | null;
  source_name?: string;
  default_framework?: string;
};

export type OpenAPIImportResult = {
  input_source: ProjectInputSource;
  created_test_cases: TestCase[];
  operation_count: number;
};

/** `TestCase.source_trace` for cases imported from an OpenAPI document. */
export type OpenAPISourceTrace = {
  kind?: string;
  method?: string;
  path?: string;
  case?: "success" | "negative" | "validation" | "authentication";
};

/* -- Workflow & reports --------------------------------------------------- */

export type WorkflowPipeline = {
  id: UUID;
  project_id: UUID;
  name: string;
  definition: Record<string, unknown>;
  enabled: boolean;
  created_at: ISODateTime;
  updated_at: ISODateTime;
};

export type WorkflowPipelineCreate = {
  name: string;
  definition?: Record<string, unknown>;
  enabled?: boolean;
};

export type ReleaseReport = {
  id: UUID;
  project_id: UUID;
  release: string;
  summary: string | null;
  risk_score: number | null;
  metrics: Record<string, unknown>;
  created_at: ISODateTime;
  updated_at: ISODateTime;
};

export type ReleaseReportCreate = {
  release: string;
  summary?: string | null;
  risk_score?: number | null;
  metrics?: Record<string, unknown>;
};

/* -- Repositories & git providers ----------------------------------------- */

export type Repository = {
  id: UUID;
  project_id: UUID;
  provider: string;
  url: string;
  default_branch: string;
  created_at: ISODateTime;
  updated_at: ISODateTime;
};

export type RepositoryCreate = {
  provider: string;
  full_name: string;
};

/** Live status of a repository's automatically managed webhook. */
export type WebhookStatusKind =
  | "healthy"
  | "unreachable"
  | "invalid_secret"
  | "no_deliveries"
  | "not_configured"
  | "error";

export type RepositoryWebhook = {
  provider: string;
  configured: boolean;
  callback_url: string | null;
  hook_id: number | null;
  active: boolean;
  events: string[];
  /** User-chosen pipeline triggers: push, pull_request, merge. */
  triggers: string[];
  secret_configured: boolean;
  status: WebhookStatusKind;
  message: string;
  last_delivery_at: ISODateTime | null;
  last_success_at: ISODateTime | null;
  last_failure_at: ISODateTime | null;
  failure_reason: string | null;
};

export type GitBranch = {
  name: string;
  protected: boolean;
};

export type GitRepositoryOption = {
  id: number;
  full_name: string;
  html_url: string;
  clone_url: string;
  default_branch: string;
  private: boolean;
};

export type PullRequest = {
  /** The local `Repository.id`, not the provider's numeric id. */
  repository_id: UUID;
  repository_url: string;
  number: number;
  title: string;
  url: string;
  state: string;
  draft: boolean;
  author: string | null;
  base_branch: string | null;
  head_branch: string | null;
  updated_at: ISODateTime | null;
  created_at: ISODateTime | null;
};

/* -- Repository analysis -------------------------------------------------- */

export type AnalysisCounts = {
  files_indexed: number;
  routes_detected: number;
  components_detected: number;
  api_endpoints_detected: number;
  existing_tests_detected: number;
  recent_commits: number;
  open_pull_requests: number;
};

export type AnalysisApiEndpoint = {
  method: string;
  path: string;
  source: string;
};

export type AnalysisCommit = {
  sha: string;
  message: string;
  date: string | null;
};

/** Flatter than `PullRequest` — this is what the analyzer stores. */
export type AnalysisPullRequest = {
  number: number | null;
  title: string;
  url: string | null;
  updated_at: string | null;
};

/**
 * `AIAnalysis.output` when `kind === "github_repository_analysis"`.
 * Despite living in the `ai_analysis` table this is deterministic static
 * analysis — regex and path heuristics over the fetched file tree.
 */
export type RepositoryAnalysisOutput = {
  kind?: string;
  repository?: { id: string; url: string; full_name: string; branch: string };
  summary?: string;
  counts?: AnalysisCounts;
  tree_truncated?: boolean;
  routes?: string[];
  components?: string[];
  api_endpoints?: AnalysisApiEndpoint[];
  existing_tests?: string[];
  test_frameworks?: string[];
  recent_commits?: AnalysisCommit[];
  open_pull_requests?: AnalysisPullRequest[];
};

/** `analysis` is null when the repository has never been analysed. */
export type RepositoryAnalysisSummary = {
  analysis: AIAnalysis | null;
};

export type RepositoryAnalysisRequest = {
  branch?: string | null;
  generate_test_cases?: boolean;
};

export type RepositoryAnalysisResult = {
  analysis: AIAnalysis;
  created_test_cases: TestCase[];
};

/* -- Integrations --------------------------------------------------------- */

export type Integration = {
  id: UUID;
  organization_id: UUID;
  provider: string;
  config: Record<string, unknown>;
  enabled: boolean;
  created_at: ISODateTime;
  updated_at: ISODateTime;
};

export type IntegrationCreate = {
  provider: string;
  config?: Record<string, unknown>;
  enabled?: boolean;
};

export type GitHubAppStatus = {
  configured: boolean;
  installed: boolean;
  installation_id: string | null;
  account_login: string | null;
  account_type: string | null;
  webhook_events_received: number;
  latest_webhook_event: string | null;
  latest_webhook_at: ISODateTime | null;
};

export type AuthorizationUrl = { authorization_url: string };
export type InstallationUrl = { installation_url: string };

/* -- Execution pipeline ---------------------------------------------------- */

export type ExecutionStep = {
  id: UUID;
  plan_id: UUID;
  name: string;
  sequence: number;
  status: string;
  attempt: number;
  started_at: ISODateTime | null;
  finished_at: ISODateTime | null;
  duration_ms: number | null;
  error_message: string | null;
  output: Record<string, unknown>;
  created_at: ISODateTime;
};

export type ExecutionLogEntry = {
  id: UUID;
  plan_id: UUID;
  step_id: UUID | null;
  level: string;
  message: string;
  context: Record<string, unknown>;
  created_at: ISODateTime;
};

export type SandboxSession = {
  id: UUID;
  plan_id: UUID;
  runtime: string;
  image: string | null;
  external_id: string | null;
  status: string;
  started_at: ISODateTime | null;
  finished_at: ISODateTime | null;
  /** Null on a terminal session means the environment was never torn down. */
  cleaned_up_at: ISODateTime | null;
  error_message: string | null;
};

export type ExecutionArtifact = {
  id: UUID;
  plan_id: UUID;
  step_id: UUID | null;
  kind: string;
  name: string | null;
  storage_url: string;
  content_type: string | null;
  size_bytes: number | null;
  metadata: Record<string, unknown>;
  created_at: ISODateTime;
};

export type ExecutionPlan = {
  id: UUID;
  project_id: UUID;
  repository_id: UUID | null;
  execution_id: UUID | null;
  webhook_delivery_id: UUID | null;
  pull_request_id: UUID | null;
  trigger: string;
  status: string;
  branch: string | null;
  commit_sha: string | null;
  strategy: string | null;
  risk_score: number | null;
  risk_band: string | null;
  started_at: ISODateTime | null;
  finished_at: ISODateTime | null;
  duration_ms: number | null;
  error_message: string | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
};

/** The impact analysis blob stored on a plan. Fields are best-effort — a run
 *  may store a partial document, so consumers guard each key. */
export type PlanImpact = {
  changed_files?: string[];
  summary?: string;
  risk_score?: number;
  risk_band?: string;
  concerns?: Record<string, string[]>;
  counts?: Record<string, number>;
  impacted?: Array<{
    path: string;
    kind: string;
    change_type: string;
    depth: number;
    risk: number;
    reasons?: string[];
  }>;
};

export type PlanSelection = {
  strategy?: string;
  rationale?: string;
  estimated_seconds_saved?: number;
  counts?: Record<string, number>;
  selected?: Array<{ path: string; score: number; confidence: string; reasons?: string[] }>;
  skipped?: string[];
  gaps?: Array<{ path: string; kind: string; risk: number; reason: string }>;
};

export type QualityScore = {
  id: UUID;
  plan_id: UUID | null;
  project_id: UUID;
  score: number;
  band: string;
  components: {
    components?: Array<{ name: string; value: number; weight: number; detail: string }>;
    available?: string[];
  };
  summary: string | null;
  created_at: ISODateTime;
};

export type ExecutionPlanDetail = ExecutionPlan & {
  impact: PlanImpact;
  dependency_graph: Record<string, unknown>;
  selection: PlanSelection;
  steps: ExecutionStep[];
  sandbox_sessions: SandboxSession[];
  quality: QualityScore | null;
};

/** `kind` discriminates how an entry should be rendered. */
export type TimelineEntry = {
  kind: "step" | "sandbox" | "log";
  name: string;
  status: string | null;
  at: ISODateTime | null;
  finished_at: ISODateTime | null;
  duration_ms: number | null;
  sequence: number | null;
  message: string | null;
  level: string | null;
  detail: Record<string, unknown>;
};

export type ExecutionTimeline = {
  plan_id: UUID;
  entries: TimelineEntry[];
  summary: {
    entries?: number;
    steps?: number;
    steps_completed?: number;
    steps_failed?: number;
    failed_step?: string | null;
    sandboxes?: number;
    leaked_sandboxes?: number;
    isolated?: boolean;
    total_step_ms?: number;
    errors?: number;
  };
};

/** These endpoints paginate, unlike the older bare-array list routes. */
export type Page<T> = {
  items: T[];
  total: number;
  limit: number;
  offset: number;
};
