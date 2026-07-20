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

/* -- Website scanner ------------------------------------------------------ */

export type ScanFormInput = {
  tag: string;
  type: string;
  name: string;
  label: string;
  required: boolean;
};

export type ScanButton = {
  type: string;
  name: string;
  text: string;
};

export type ScanDropdown = {
  name: string;
  label: string;
  required: boolean;
};

export type ScanForm = {
  action: string;
  method: string;
  inputs: ScanFormInput[];
  buttons: ScanButton[];
  dropdowns: ScanDropdown[];
};

export type ScanPage = {
  url: string;
  title: string | null;
  headings: string[];
  forms: ScanForm[];
  buttons: ScanButton[];
  dropdowns: ScanDropdown[];
  outbound_links: string[];
};

export type ScanFlowNode = {
  id: string;
  label: string;
  url: string;
  forms: number;
  buttons: number;
  dropdowns: number;
  workflows: string[];
};

export type ScanFlowEdge = {
  source: string;
  target: string;
};

export type CoverageBucket = {
  covered: number;
  total: number;
  percent: number;
};

/**
 * `workflows` is a bare string list, unlike its five sibling keys which are
 * `CoverageBucket` objects — the backend shape is genuinely asymmetric here.
 */
export type ScanCoverageMap = {
  pages?: CoverageBucket;
  navigation?: CoverageBucket;
  forms?: CoverageBucket;
  buttons?: CoverageBucket;
  dropdowns?: CoverageBucket;
  workflows?: string[];
};

/** `status` is absent on transport errors — only HTTP failures carry it. */
export type ScanError = {
  url: string;
  status?: number;
  message: string;
};

export type WebsiteScan = {
  id: UUID;
  project_id: UUID;
  url: string;
  status: string;
  pages_crawled: number;
  forms_detected: number;
  buttons_detected: number;
  dropdowns_detected: number;
  workflows_detected: number;
  user_flow_graph: { nodes?: ScanFlowNode[]; edges?: ScanFlowEdge[] };
  application_map: { root_url?: string; pages?: ScanPage[] };
  coverage_map: ScanCoverageMap;
  errors: ScanError[];
  created_at: ISODateTime;
  updated_at: ISODateTime;
};

export type WebsiteScanCreate = {
  url: string;
  max_pages?: number;
  max_depth?: number;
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

export type ExecutionPlanDetail = ExecutionPlan & {
  impact: Record<string, unknown>;
  dependency_graph: Record<string, unknown>;
  selection: Record<string, unknown>;
  steps: ExecutionStep[];
  sandbox_sessions: SandboxSession[];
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
