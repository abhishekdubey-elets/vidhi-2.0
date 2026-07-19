"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, FileJson2, KeyRound, Loader2, Shield, UploadCloud } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { apiBaseUrl, getStoredAuthSession, persistSelectedProject, readApiError } from "@/lib/auth-client";

type Project = { id: string; name: string; base_url?: string | null };

type TestCase = {
  id: string;
  title: string;
  framework: string;
  category: string;
  priority: string;
  status: string;
  source_trace: { kind?: string; method?: string; path?: string; case?: string };
};

type InputSource = {
  id: string;
  source_type: string;
  name: string;
  uri?: string | null;
  status: string;
  metadata?: { operation_count?: number; test_case_count?: number; title?: string; version?: string };
  error_message?: string | null;
  created_at: string;
};

type OpenAPIImportResult = {
  input_source: InputSource;
  created_test_cases: TestCase[];
  operation_count: number;
};

type Metric = {
  label: string;
  value: number;
  icon: typeof FileJson2;
  tone: "green" | "cyan" | "amber";
};

function projectNameFromSpec(url: string) {
  try {
    const hostname = new URL(url).hostname.replace(/^www\./, "");
    return hostname || "API testing project";
  } catch {
    return "API testing project";
  }
}

function formatSourceStatus(status: string) {
  return status.replace(/_/g, " ");
}

function sourceTone(status: string): "green" | "cyan" | "amber" | "red" | "neutral" {
  if (status === "completed") return "green";
  if (status === "failed") return "red";
  if (status === "processing") return "cyan";
  return "amber";
}

export default function ApiTestingPage() {
  const [specUrl, setSpecUrl] = useState("");
  const [specContent, setSpecContent] = useState("");
  const [framework, setFramework] = useState("playwright");
  const [projectId, setProjectId] = useState<string | null>(null);
  const [testCases, setTestCases] = useState<TestCase[]>([]);
  const [sources, setSources] = useState<InputSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const authHeaders = useCallback(() => {
    const { accessToken, organizationId } = getStoredAuthSession();
    if (!accessToken || !organizationId) return null;
    return {
      accept: "application/json",
      authorization: `Bearer ${accessToken}`,
      "x-qautoai-organization-id": organizationId
    };
  }, []);

  const loadProjectData = useCallback(async (id: string, headers: Record<string, string>) => {
    const [testCasesResponse, sourcesResponse] = await Promise.all([
      fetch(`${apiBaseUrl}/projects/${id}/test-cases`, { headers }),
      fetch(`${apiBaseUrl}/projects/${id}/input-sources`, { headers })
    ]);

    if (!testCasesResponse.ok) throw new Error(await readApiError(testCasesResponse));
    if (!sourcesResponse.ok) throw new Error(await readApiError(sourcesResponse));

    setTestCases((await testCasesResponse.json()) as TestCase[]);
    setSources((await sourcesResponse.json()) as InputSource[]);
  }, []);

  useEffect(() => {
    async function load() {
      const headers = authHeaders();
      if (!headers) {
        setError("Log in or sign up before importing an API specification.");
        setLoading(false);
        return;
      }

      try {
        const projectsResponse = await fetch(`${apiBaseUrl}/projects`, { headers });
        if (!projectsResponse.ok) throw new Error(await readApiError(projectsResponse));

        const projects = (await projectsResponse.json()) as Project[];
        const savedProjectId = localStorage.getItem("qautoai.projectId");
        const selectedProject = projects.find((project) => project.id === savedProjectId) ?? projects[0];
        if (!selectedProject) return;

        persistSelectedProject(selectedProject.id);
        setProjectId(selectedProject.id);
        await loadProjectData(selectedProject.id, headers);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Unable to load API testing data.");
      } finally {
        setLoading(false);
      }
    }

    void load();
  }, [authHeaders, loadProjectData]);

  const openApiTestCases = useMemo(
    () => testCases.filter((testCase) => testCase.source_trace?.kind === "openapi"),
    [testCases]
  );
  const metrics = useMemo<Metric[]>(() => {
    const count = (category: string) => openApiTestCases.filter((testCase) => testCase.category === category).length;
    return [
      { label: "API tests", value: count("api"), icon: FileJson2, tone: "green" },
      { label: "Authentication tests", value: count("security"), icon: KeyRound, tone: "cyan" },
      { label: "Validation tests", value: count("boundary"), icon: Shield, tone: "amber" },
      { label: "Negative tests", value: count("negative"), icon: AlertTriangle, tone: "green" }
    ];
  }, [openApiTestCases]);
  const endpoints = useMemo(() => {
    const grouped = new Map<string, TestCase[]>();
    for (const testCase of openApiTestCases) {
      const method = testCase.source_trace?.method;
      const path = testCase.source_trace?.path;
      if (!method || !path) continue;
      const key = `${method} ${path}`;
      grouped.set(key, [...(grouped.get(key) ?? []), testCase]);
    }
    return [...grouped.entries()].map(([endpoint, cases]) => ({
      endpoint,
      cases,
      priorities: [...new Set(cases.map((testCase) => testCase.priority))]
    }));
  }, [openApiTestCases]);
  const openApiSources = useMemo(() => sources.filter((source) => source.source_type === "openapi"), [sources]);

  async function ensureProject(headers: Record<string, string>) {
    if (projectId) return projectId;
    const createResponse = await fetch(`${apiBaseUrl}/projects`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({
        name: projectNameFromSpec(specUrl),
        base_url: specUrl.trim() || null,
        description: "Created from API Testing"
      })
    });
    if (!createResponse.ok) throw new Error(await readApiError(createResponse));
    const project = (await createResponse.json()) as Project;
    persistSelectedProject(project.id);
    setProjectId(project.id);
    return project.id;
  }

  async function importSpec(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    const url = specUrl.trim();
    const content = specContent.trim();
    if (!url && !content) {
      setError("Enter an OpenAPI URL or paste an OpenAPI JSON/YAML document.");
      return;
    }

    const headers = authHeaders();
    if (!headers) {
      setError("Log in or sign up before importing an API specification.");
      return;
    }

    setImporting(true);
    try {
      const selectedProjectId = await ensureProject(headers);
      const response = await fetch(`${apiBaseUrl}/projects/${selectedProjectId}/openapi/import`, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({
          url: url || null,
          content: content || null,
          source_name: url || "Pasted OpenAPI specification",
          default_framework: framework
        })
      });
      if (!response.ok) throw new Error(await readApiError(response));

      const result = (await response.json()) as OpenAPIImportResult;
      await loadProjectData(selectedProjectId, headers);
      setSuccess(`Imported ${result.operation_count} API operations and created ${result.created_test_cases.length} test cases.`);
      setSpecContent("");
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : "Unable to import the OpenAPI specification.");
    } finally {
      setImporting(false);
    }
  }

  const noProject = !loading && !projectId;

  return (
    <>
      <PageHeading
        eyebrow="API testing"
        title="Generate API tests from an OpenAPI specification."
        description="Import a Swagger or OpenAPI URL, or paste a JSON/YAML specification. QAutoAI persists the source and generates API, validation, authentication, and negative test cases from documented operations."
        action={<Button form="openapi-import-form" disabled={importing}><UploadCloud className="h-4 w-4" />{importing ? "Importing" : "Import spec"}</Button>}
      />

      <Card>
        <CardContent className="p-4">
          <form id="openapi-import-form" onSubmit={importSpec} className="space-y-3">
            <div className="grid gap-3 md:grid-cols-[1fr_160px_auto]">
              <Input
                value={specUrl}
                onChange={(event) => setSpecUrl(event.target.value)}
                placeholder="https://api.example.com/openapi.json"
                aria-label="OpenAPI specification URL"
              />
              <select
                value={framework}
                onChange={(event) => setFramework(event.target.value)}
                aria-label="Generated test framework"
                className="h-10 rounded-md border border-border bg-white/[0.04] px-3 text-sm text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
              >
                <option value="playwright">Playwright</option>
                <option value="cypress">Cypress</option>
                <option value="selenium">Selenium</option>
              </select>
              <Button type="submit" disabled={importing}>{importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}{importing ? "Importing" : "Analyze API"}</Button>
            </div>
            <Textarea
              value={specContent}
              onChange={(event) => setSpecContent(event.target.value)}
              placeholder="Or paste an OpenAPI JSON or YAML document"
              aria-label="OpenAPI specification content"
              className="min-h-28 font-mono text-xs"
            />
          </form>
        </CardContent>
      </Card>

      {error && <div className="mt-4 flex items-start gap-3 rounded-lg border border-red-400/25 bg-red-400/10 p-4 text-sm text-red-100"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
      {success && <div className="mt-4 rounded-lg border border-primary/25 bg-primary/10 p-4 text-sm text-primary">{success}</div>}

      {loading ? (
        <Card className="mt-4"><CardContent className="flex min-h-56 items-center justify-center gap-3 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading API testing data...</CardContent></Card>
      ) : noProject ? (
        <div className="mt-4"><EmptyState title="No project selected" description="Import an OpenAPI specification to create a project, or create a project from the website scanner." /></div>
      ) : (
        <>
          <div className="mt-4 grid gap-4 lg:grid-cols-4">
            {metrics.map((metric) => {
              const Icon = metric.icon;
              return <Card key={metric.label}><CardContent className="p-5"><Icon className="h-5 w-5 text-primary" /><div className="mt-4 text-3xl font-semibold">{metric.value}</div><div className="mt-1 flex items-center justify-between gap-3 text-sm text-muted-foreground"><span>{metric.label}</span><Badge tone={metric.tone}>generated</Badge></div></CardContent></Card>;
            })}
          </div>

          <div className="mt-4 grid gap-4 xl:grid-cols-[1.4fr_0.6fr]">
            <Card>
              <CardHeader><CardTitle>Generated request matrix</CardTitle></CardHeader>
              <CardContent>
                {endpoints.length === 0 ? <EmptyState title="No API test cases yet" description="Import an OpenAPI specification to generate a request matrix from its documented endpoints." /> : (
                  <div className="overflow-x-auto"><table className="w-full min-w-[660px] text-left text-sm"><thead className="text-muted-foreground"><tr className="border-b border-border"><th className="py-3">Endpoint</th><th className="py-3">Generated tests</th><th className="py-3">Priority</th><th className="py-3">Status</th></tr></thead><tbody>{endpoints.map(({ endpoint, cases, priorities }) => <tr key={endpoint} className="border-b border-border/70"><td className="py-3 font-medium">{endpoint}</td><td className="py-3 text-muted-foreground">{cases.length}</td><td className="py-3"><Badge tone={priorities.includes("high") ? "red" : "amber"}>{priorities.join(", ")}</Badge></td><td className="py-3"><Badge tone="cyan">draft</Badge></td></tr>)}</tbody></table></div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>Imported specifications</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                {openApiSources.length === 0 ? <p className="text-sm leading-6 text-muted-foreground">No OpenAPI specification has been imported for this project.</p> : openApiSources.map((source) => <div key={source.id} className="min-w-0 rounded-md border border-border bg-white/[0.03] p-3"><div className="flex items-start justify-between gap-3"><p className="min-w-0 break-words text-sm font-medium">{source.name}</p><Badge tone={sourceTone(source.status)}>{formatSourceStatus(source.status)}</Badge></div>{source.metadata?.operation_count !== undefined && <p className="mt-2 text-xs text-muted-foreground">{source.metadata.operation_count} operations, {source.metadata.test_case_count ?? 0} generated cases</p>}{source.error_message && <p className="mt-2 break-words text-xs text-red-200">{source.error_message}</p>}</div>)}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </>
  );
}
