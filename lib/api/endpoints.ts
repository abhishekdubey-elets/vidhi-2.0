"use client";

import { publicRequest, request } from "./client";
import type {
  AIAnalysis,
  AITestGenerationRequest,
  AITestGenerationResult,
  AuthResponse,
  AuthorizationUrl,
  BugReport,
  BugReportCreate,
  DashboardMetrics,
  Execution,
  ExecutionCreate,
  GitBranch,
  GitHubAppStatus,
  GitRepositoryOption,
  InstallationUrl,
  Integration,
  IntegrationCreate,
  OpenAPIImportRequest,
  OpenAPIImportResult,
  Project,
  ProjectCreate,
  ProjectInputSource,
  PullRequest,
  ReleaseReport,
  ReleaseReportCreate,
  Repository,
  RepositoryAnalysisRequest,
  RepositoryAnalysisResult,
  RepositoryAnalysisSummary,
  RepositoryCreate,
  Screenshot,
  TestCase,
  TestCaseCreate,
  User,
  UUID,
  WebsiteScan,
  WebsiteScanCreate,
  WorkflowPipeline,
  WorkflowPipelineCreate
} from "./types";

/*
 * One function per backend route. Path construction lives here so screens never
 * hand-build URLs, and every `key` doubles as the cache key used by `useQuery`.
 */

/* -- Auth ----------------------------------------------------------------- */

export const login = (body: { email: string; password: string; organization_slug?: string | null }) =>
  publicRequest<AuthResponse>("/auth/login", body);

export const signup = (body: {
  email: string;
  password: string;
  name?: string | null;
  organization_name: string;
}) => publicRequest<AuthResponse>("/auth/signup", body);

export const getMe = () => request<User>("/me");
export const listUsers = () => request<User[]>("/users");

/* -- Projects ------------------------------------------------------------- */

export const listProjects = () => request<Project[]>("/projects");
export const getProject = (projectId: UUID) => request<Project>(`/projects/${projectId}`);
export const createProject = (body: ProjectCreate) =>
  request<Project>("/projects", { method: "POST", body });
/**
 * Resolves `true` rather than `void` so callers can use the same
 * `if (!result) return;` failure guard as every other mutation — `useMutation`
 * returns `null` on error, and `undefined` would be indistinguishable from it.
 */
export const deleteProject = (projectId: UUID) =>
  request<void>(`/projects/${projectId}`, { method: "DELETE" }).then(() => true as const);

export const getDashboardMetrics = (projectId: UUID) =>
  request<DashboardMetrics>(`/projects/${projectId}/dashboard`);

/* -- Test cases ----------------------------------------------------------- */

export const listTestCases = (projectId: UUID) =>
  request<TestCase[]>(`/projects/${projectId}/test-cases`);
export const createTestCase = (projectId: UUID, body: TestCaseCreate) =>
  request<TestCase>(`/projects/${projectId}/test-cases`, { method: "POST", body });

/* -- Input sources & OpenAPI ---------------------------------------------- */

export const listInputSources = (projectId: UUID) =>
  request<ProjectInputSource[]>(`/projects/${projectId}/input-sources`);

export const importOpenApi = (projectId: UUID, body: OpenAPIImportRequest) =>
  request<OpenAPIImportResult>(`/projects/${projectId}/openapi/import`, { method: "POST", body });

/* -- Executions ----------------------------------------------------------- */

export const listExecutions = (projectId: UUID) =>
  request<Execution[]>(`/projects/${projectId}/executions`);
export const createExecution = (projectId: UUID, body: ExecutionCreate) =>
  request<Execution>(`/projects/${projectId}/executions`, { method: "POST", body });

/**
 * Project-wide, with no per-execution filter — the API exposes no way to scope
 * screenshots to a single run.
 */
export const listScreenshots = (projectId: UUID) =>
  request<Screenshot[]>(`/projects/${projectId}/screenshots`);

/* -- Bug reports ---------------------------------------------------------- */

export const listBugReports = (projectId: UUID) =>
  request<BugReport[]>(`/projects/${projectId}/bug-reports`);
export const createBugReport = (projectId: UUID, body: BugReportCreate) =>
  request<BugReport>(`/projects/${projectId}/bug-reports`, { method: "POST", body });

/* -- AI ------------------------------------------------------------------- */

export const listAiAnalysis = (projectId: UUID) =>
  request<AIAnalysis[]>(`/projects/${projectId}/ai-analysis`);
export const generateTests = (projectId: UUID, body: AITestGenerationRequest) =>
  request<AITestGenerationResult>(`/projects/${projectId}/ai/generate-tests`, { method: "POST", body });

/* -- Website scanner ------------------------------------------------------ */

export const listWebsiteScans = (projectId: UUID) =>
  request<WebsiteScan[]>(`/projects/${projectId}/website-scans`);

/**
 * Runs the crawl synchronously — the request stays open for the whole scan, so
 * callers should not impose a short timeout.
 */
export const createWebsiteScan = (projectId: UUID, body: WebsiteScanCreate) =>
  request<WebsiteScan>(`/projects/${projectId}/website-scans`, { method: "POST", body });

/* -- Workflow & release reports ------------------------------------------- */

export const listWorkflowPipelines = (projectId: UUID) =>
  request<WorkflowPipeline[]>(`/projects/${projectId}/workflow-pipelines`);
export const createWorkflowPipeline = (projectId: UUID, body: WorkflowPipelineCreate) =>
  request<WorkflowPipeline>(`/projects/${projectId}/workflow-pipelines`, { method: "POST", body });

export const listReleaseReports = (projectId: UUID) =>
  request<ReleaseReport[]>(`/projects/${projectId}/release-reports`);
export const createReleaseReport = (projectId: UUID, body: ReleaseReportCreate) =>
  request<ReleaseReport>(`/projects/${projectId}/release-reports`, { method: "POST", body });

/* -- Repositories --------------------------------------------------------- */

export const listRepositories = (projectId: UUID) =>
  request<Repository[]>(`/projects/${projectId}/repositories`);

export const attachGithubRepository = (projectId: UUID, body: RepositoryCreate) =>
  request<Repository>(`/projects/${projectId}/repositories/github`, { method: "POST", body });

export const attachGitlabRepository = (projectId: UUID, body: RepositoryCreate) =>
  request<Repository>(`/projects/${projectId}/repositories/gitlab`, { method: "POST", body });

/** Resolves `true` on success — see `deleteProject` for why. */
export const detachRepository = (projectId: UUID, repositoryId: UUID) =>
  request<void>(`/projects/${projectId}/repositories/${repositoryId}`, { method: "DELETE" }).then(
    () => true as const
  );

export const listRepositoryBranches = (projectId: UUID, repositoryId: UUID) =>
  request<GitBranch[]>(`/projects/${projectId}/repositories/${repositoryId}/github/branches`);

export const getRepositoryAnalysis = (projectId: UUID, repositoryId: UUID) =>
  request<RepositoryAnalysisSummary>(`/projects/${projectId}/repositories/${repositoryId}/analysis`);

export const runRepositoryAnalysis = (
  projectId: UUID,
  repositoryId: UUID,
  body: RepositoryAnalysisRequest
) =>
  request<RepositoryAnalysisResult>(`/projects/${projectId}/repositories/${repositoryId}/analysis`, {
    method: "POST",
    body
  });

/** `repositoryId` narrows the result to a single attached repository. */
export const listPullRequests = (projectId: UUID, repositoryId?: UUID) =>
  request<PullRequest[]>(
    `/projects/${projectId}/github/pull-requests${repositoryId ? `?repository_id=${repositoryId}` : ""}`
  );

/* -- Integrations --------------------------------------------------------- */

export const listIntegrations = () => request<Integration[]>("/integrations");
export const createIntegration = (body: IntegrationCreate) =>
  request<Integration>("/integrations", { method: "POST", body });

export const authorizeGithub = () => request<AuthorizationUrl>("/integrations/github/authorize");
export const authorizeGitlab = () => request<AuthorizationUrl>("/integrations/gitlab/authorize");

export const listGithubRepositories = () =>
  request<GitRepositoryOption[]>("/integrations/github/repositories");
export const listGitlabRepositories = () =>
  request<GitRepositoryOption[]>("/integrations/gitlab/repositories");

export const getGithubAppStatus = () =>
  request<GitHubAppStatus>("/integrations/github-app/status");

/** POST with no body — the backend derives everything from the principal. */
export const createGithubAppInstallationUrl = () =>
  request<InstallationUrl>("/integrations/github-app/installation-url", { method: "POST", body: {} });

/* -- Cache keys ----------------------------------------------------------- */

/**
 * Stable keys for `useQuery`. Grouping them here keeps invalidation honest —
 * a mutation can invalidate `keys.executions(projectId)` without guessing at
 * the string a screen happened to use.
 */
export const keys = {
  me: () => "me",
  users: () => "users",
  projects: () => "projects",
  project: (id: UUID) => `projects/${id}`,
  dashboard: (id: UUID) => `projects/${id}/dashboard`,
  testCases: (id: UUID) => `projects/${id}/test-cases`,
  inputSources: (id: UUID) => `projects/${id}/input-sources`,
  executions: (id: UUID) => `projects/${id}/executions`,
  screenshots: (id: UUID) => `projects/${id}/screenshots`,
  bugReports: (id: UUID) => `projects/${id}/bug-reports`,
  aiAnalysis: (id: UUID) => `projects/${id}/ai-analysis`,
  websiteScans: (id: UUID) => `projects/${id}/website-scans`,
  pipelines: (id: UUID) => `projects/${id}/workflow-pipelines`,
  releaseReports: (id: UUID) => `projects/${id}/release-reports`,
  repositories: (id: UUID) => `projects/${id}/repositories`,
  repositoryAnalysis: (projectId: UUID, repositoryId: UUID) =>
    `projects/${projectId}/repositories/${repositoryId}/analysis`,
  branches: (projectId: UUID, repositoryId: UUID) =>
    `projects/${projectId}/repositories/${repositoryId}/branches`,
  pullRequests: (projectId: UUID, repositoryId?: UUID) =>
    `projects/${projectId}/pull-requests${repositoryId ? `/${repositoryId}` : ""}`,
  integrations: () => "integrations",
  githubAppStatus: () => "integrations/github-app/status",
  githubRepositories: () => "integrations/github/repositories",
  gitlabRepositories: () => "integrations/gitlab/repositories"
} as const;
