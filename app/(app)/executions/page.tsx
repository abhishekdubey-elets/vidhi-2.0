"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Clock3, GitBranch, Loader2 } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { apiBaseUrl, getStoredAuthSession, persistSelectedProject, readApiError } from "@/lib/auth-client";

type Project = { id: string; name: string };
type Execution = {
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

function tone(status: string): "green" | "cyan" | "amber" | "red" | "neutral" {
  if (["passed", "completed", "success"].includes(status.toLowerCase())) return "green";
  if (["failed", "error"].includes(status.toLowerCase())) return "red";
  if (["running", "processing"].includes(status.toLowerCase())) return "cyan";
  if (["queued", "pending"].includes(status.toLowerCase())) return "amber";
  return "neutral";
}

function duration(seconds: number) {
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export default function ExecutionsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [executions, setExecutions] = useState<Execution[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const headers = useCallback(() => {
    const { accessToken, organizationId } = getStoredAuthSession();
    return accessToken && organizationId ? { accept: "application/json", authorization: `Bearer ${accessToken}`, "x-qautoai-organization-id": organizationId } : null;
  }, []);

  const loadExecutions = useCallback(async (id: string, requestHeaders: Record<string, string>) => {
    const response = await fetch(`${apiBaseUrl}/projects/${id}/executions`, { headers: requestHeaders });
    if (!response.ok) throw new Error(await readApiError(response));
    setExecutions((await response.json()) as Execution[]);
  }, []);

  useEffect(() => {
    async function load() {
      const requestHeaders = headers();
      if (!requestHeaders) {
        setError("Log in or sign up to view execution history.");
        setLoading(false);
        return;
      }
      try {
        const response = await fetch(`${apiBaseUrl}/projects`, { headers: requestHeaders });
        if (!response.ok) throw new Error(await readApiError(response));
        const availableProjects = (await response.json()) as Project[];
        const selected = availableProjects.find((project) => project.id === localStorage.getItem("qautoai.projectId")) ?? availableProjects[0];
        setProjects(availableProjects);
        if (!selected) return;
        setProjectId(selected.id);
        persistSelectedProject(selected.id);
        await loadExecutions(selected.id, requestHeaders);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Unable to load execution history.");
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [headers, loadExecutions]);

  async function selectProject(nextProjectId: string) {
    const requestHeaders = headers();
    if (!requestHeaders) return;
    setProjectId(nextProjectId);
    persistSelectedProject(nextProjectId);
    setError(null);
    try {
      await loadExecutions(nextProjectId, requestHeaders);
    } catch (selectionError) {
      setError(selectionError instanceof Error ? selectionError.message : "Unable to load this project.");
    }
  }

  return <>
    <PageHeading eyebrow="Execution history" title="Review persisted test execution results." description="Execution workers record browser, API, and responsive runs here after they complete." />
    {error && <div className="mb-4 flex items-start gap-3 rounded-lg border border-red-400/25 bg-red-400/10 p-4 text-sm text-red-100"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
    {loading ? <Card><CardContent className="flex min-h-64 items-center justify-center gap-3 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading executions...</CardContent></Card> : !projectId ? <EmptyState title="No project selected" description="Create a project before viewing execution history." /> : <>
      <label className="mb-6 grid max-w-xl gap-1.5 text-sm text-muted-foreground">Project<select value={projectId} onChange={(event) => void selectProject(event.target.value)} className="h-10 rounded-md border border-border bg-white/[0.04] px-3 text-sm text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20">{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>
      {executions.length === 0 ? <EmptyState title="No executions recorded" description="A connected execution worker will add real results here after it runs a test suite." /> : <div className="space-y-4">{executions.map((execution) => <Card key={execution.id}><CardHeader className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between"><div><CardTitle>Execution {execution.id.slice(0, 8)}</CardTitle><p className="mt-2 flex items-center gap-2 text-sm text-muted-foreground"><Clock3 className="h-4 w-4" />{new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(execution.created_at))}</p></div><Badge tone={tone(execution.status)}>{execution.status}</Badge></CardHeader><CardContent><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"><Metric label="Total" value={execution.total_tests} /><Metric label="Passed" value={execution.passed_tests} /><Metric label="Failed" value={execution.failed_tests} /><Metric label="Skipped" value={execution.skipped_tests} /><Metric label="Duration" value={duration(execution.duration_seconds)} /></div><div className="mt-4 flex flex-wrap gap-2 text-sm text-muted-foreground">{execution.branch && <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-white/[0.03] px-2.5 py-1"><GitBranch className="h-3.5 w-3.5" />{execution.branch}</span>}{execution.commit_sha && <span className="rounded-md border border-border bg-white/[0.03] px-2.5 py-1 font-mono text-xs">{execution.commit_sha}</span>}{execution.browsers.map((browser) => <Badge key={browser} tone="cyan">{browser}</Badge>)}</div></CardContent></Card>)}</div>}
    </>}
  </>;
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return <div className="rounded-md border border-border bg-white/[0.03] p-3"><p className="text-xl font-semibold">{value}</p><p className="mt-1 text-xs text-muted-foreground">{label}</p></div>;
}
