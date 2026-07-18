const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api/v1";

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number | "network"; message: string };

export type Project = {
  id: string;
  name: string;
  base_url?: string | null;
  description?: string | null;
  created_at: string;
  updated_at: string;
};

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

export type Execution = {
  id: string;
  status: string;
  total_tests: number;
  passed_tests: number;
  failed_tests: number;
  skipped_tests: number;
  duration_seconds: number;
  branch?: string | null;
  commit_sha?: string | null;
  browsers: string[];
  created_at: string;
};

export type TestCase = {
  id: string;
  title: string;
  framework: string;
  category: string;
  priority: string;
  status: string;
  created_at: string;
};

export type BugReport = {
  id: string;
  title: string;
  severity: string;
  priority: string;
  status: string;
  created_at: string;
};

export type ReleaseReport = {
  id: string;
  release: string;
  summary?: string | null;
  risk_score?: number | null;
  metrics: Record<string, unknown>;
  created_at: string;
};

export type WorkflowPipeline = {
  id: string;
  name: string;
  definition: Record<string, unknown>;
  enabled: boolean;
  created_at: string;
};

export type Integration = {
  id: string;
  provider: string;
  enabled: boolean;
  created_at: string;
};

export type User = {
  id: string;
  email: string;
  name?: string | null;
  disabled: boolean;
  created_at: string;
};

function headers(): HeadersInit {
  const result: Record<string, string> = { accept: "application/json" };
  if (process.env.QAUTOAI_API_TOKEN) {
    result.authorization = `Bearer ${process.env.QAUTOAI_API_TOKEN}`;
  }
  if (process.env.QAUTOAI_ORGANIZATION_ID) {
    result["x-qautoai-organization-id"] = process.env.QAUTOAI_ORGANIZATION_ID;
  }
  return result;
}

export async function apiFetch<T>(path: string): Promise<ApiResult<T>> {
  try {
    const response = await fetch(`${API_URL}${path}`, {
      headers: headers(),
      cache: "no-store"
    });

    if (!response.ok) {
      let message = response.statusText;
      try {
        const body = await response.json();
        message = body.detail ?? message;
      } catch {
        // Keep status text when the response is not JSON.
      }
      return { ok: false, status: response.status, message };
    }

    return { ok: true, data: (await response.json()) as T };
  } catch {
    return {
      ok: false,
      status: "network",
      message: "Backend API is unavailable. Start FastAPI and configure NEXT_PUBLIC_API_URL."
    };
  }
}

export async function getProjects() {
  return apiFetch<Project[]>("/projects");
}

export async function getSelectedProject(): Promise<ApiResult<Project | null>> {
  const projects = await getProjects();
  if (!projects.ok) return projects;
  const configuredId = process.env.QAUTOAI_PROJECT_ID;
  if (configuredId) {
    return { ok: true, data: projects.data.find((project) => project.id === configuredId) ?? null };
  }
  return { ok: true, data: projects.data[0] ?? null };
}

export function apiStateMessage(result: ApiResult<unknown>) {
  if (result.ok) return null;
  if (result.status === 401) {
    return {
      title: "Authentication is required",
      description:
        "Configure QAUTOAI_API_TOKEN and QAUTOAI_ORGANIZATION_ID with a real backend token and organization before this page can display data.",
      kind: "auth" as const
    };
  }
  if (result.status === 403) {
    return {
      title: "Authorization failed",
      description: result.message,
      kind: "auth" as const
    };
  }
  return {
    title: "Backend data unavailable",
    description: result.message,
    kind: "error" as const
  };
}
