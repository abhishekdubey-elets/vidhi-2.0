"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, FileSearch, Loader2 } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { apiBaseUrl, getStoredAuthSession, persistSelectedProject, readApiError } from "@/lib/auth-client";

type Project = { id: string; name: string };
type ReleaseReport = { id: string; release: string; summary?: string | null; risk_score?: number | null; metrics: Record<string, unknown>; created_at: string };

function riskTone(score?: number | null): "green" | "amber" | "red" | "neutral" {
  if (score === null || score === undefined) return "neutral";
  if (score < 35) return "green";
  if (score < 70) return "amber";
  return "red";
}

export default function ReportsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [reports, setReports] = useState<ReleaseReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const headers = useCallback(() => {
    const { accessToken, organizationId } = getStoredAuthSession();
    return accessToken && organizationId ? { accept: "application/json", authorization: `Bearer ${accessToken}`, "x-qautoai-organization-id": organizationId } : null;
  }, []);

  const loadReports = useCallback(async (id: string, requestHeaders: Record<string, string>) => {
    const response = await fetch(`${apiBaseUrl}/projects/${id}/release-reports`, { headers: requestHeaders });
    if (!response.ok) throw new Error(await readApiError(response));
    setReports((await response.json()) as ReleaseReport[]);
  }, []);

  useEffect(() => {
    async function load() {
      const requestHeaders = headers();
      if (!requestHeaders) {
        setError("Log in or sign up to view release reports.");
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
        await loadReports(selected.id, requestHeaders);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Unable to load release reports.");
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [headers, loadReports]);

  async function selectProject(nextProjectId: string) {
    const requestHeaders = headers();
    if (!requestHeaders) return;
    setProjectId(nextProjectId);
    persistSelectedProject(nextProjectId);
    setError(null);
    try {
      await loadReports(nextProjectId, requestHeaders);
    } catch (selectionError) {
      setError(selectionError instanceof Error ? selectionError.message : "Unable to load this project.");
    }
  }

  return <>
    <PageHeading eyebrow="Release reports" title="Review persisted release risk reports." description="Release reports appear here after an approved reporting workflow creates and stores them." />
    {error && <div className="mb-4 flex items-start gap-3 rounded-lg border border-red-400/25 bg-red-400/10 p-4 text-sm text-red-100"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
    {loading ? <Card><CardContent className="flex min-h-64 items-center justify-center gap-3 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading release reports...</CardContent></Card> : !projectId ? <EmptyState title="No project selected" description="Create a project before viewing its release reports." /> : <>
      <label className="mb-6 grid max-w-xl gap-1.5 text-sm text-muted-foreground">Project<select value={projectId} onChange={(event) => void selectProject(event.target.value)} className="h-10 rounded-md border border-border bg-white/[0.04] px-3 text-sm text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20">{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>
      {reports.length === 0 ? <EmptyState title="No release reports recorded" description="AI-generated release reporting is not configured for this project yet." /> : <div className="space-y-4">{reports.map((report) => <Card key={report.id}><CardHeader className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between"><div><CardTitle>{report.release}</CardTitle><p className="mt-2 text-sm text-muted-foreground">Created {new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(report.created_at))}</p></div><Badge tone={riskTone(report.risk_score)}>{report.risk_score === null || report.risk_score === undefined ? "Risk not scored" : `Risk ${report.risk_score}/100`}</Badge></CardHeader><CardContent className="space-y-4">{report.summary ? <p className="text-sm leading-6 text-muted-foreground">{report.summary}</p> : <p className="text-sm text-muted-foreground">No executive summary was stored for this release.</p>}<ReportMetrics metrics={report.metrics} /></CardContent></Card>)}</div>}
    </>}
  </>;
}

function ReportMetrics({ metrics }: { metrics: Record<string, unknown> }) {
  const entries = Object.entries(metrics).filter(([, value]) => ["string", "number", "boolean"].includes(typeof value));
  if (entries.length === 0) return <p className="text-sm text-muted-foreground">No structured release metrics were stored.</p>;
  return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{entries.map(([label, value]) => <div key={label} className="rounded-md border border-border bg-white/[0.03] p-3"><p className="text-sm font-medium">{String(value)}</p><p className="mt-1 text-xs text-muted-foreground">{label.replace(/_/g, " ")}</p></div>)}</div>;
}
