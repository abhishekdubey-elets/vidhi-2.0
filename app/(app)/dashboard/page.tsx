"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowUpRight, Bot, Loader2 } from "lucide-react";
import { BrowserDistribution, CoverageBars, ExecutionTrend, type DistributionDatum, type ExecutionTrendDatum } from "@/components/dashboard/charts";
import { StatCard } from "@/components/dashboard/stat-card";
import { EmptyState } from "@/components/empty-state";
import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { apiBaseUrl, getStoredAuthSession, persistSelectedProject, readApiError } from "@/lib/auth-client";

type Project = { id: string; name: string };
type Metrics = {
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
type Execution = {
  id: string;
  status: string;
  total_tests: number;
  passed_tests: number;
  failed_tests: number;
  duration_seconds: number;
  branch?: string | null;
  browsers: string[];
  created_at: string;
};
type TestCase = { id: string; category: string };
type AIAnalysis = { id: string; kind: string; output: Record<string, unknown>; created_at: string };
type ReleaseReport = { id: string; release: string; risk_score?: number | null; created_at: string };

function formatDuration(seconds: number) {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return remainingSeconds ? `${minutes}m ${remainingSeconds}s` : `${minutes}m`;
}

function statusTone(status: string): "green" | "cyan" | "amber" | "red" | "neutral" {
  if (["passed", "completed", "success"].includes(status.toLowerCase())) return "green";
  if (["failed", "error"].includes(status.toLowerCase())) return "red";
  if (["running", "processing"].includes(status.toLowerCase())) return "cyan";
  return "amber";
}

function analysisText(analysis: AIAnalysis) {
  const candidate = analysis.output.summary ?? analysis.output.suggestion ?? analysis.output.message;
  return typeof candidate === "string" ? candidate : null;
}

export default function DashboardPage() {
  const [projectId, setProjectId] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [executions, setExecutions] = useState<Execution[]>([]);
  const [testCases, setTestCases] = useState<TestCase[]>([]);
  const [analyses, setAnalyses] = useState<AIAnalysis[]>([]);
  const [reports, setReports] = useState<ReleaseReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const authHeaders = useCallback(() => {
    const { accessToken, organizationId } = getStoredAuthSession();
    if (!accessToken || !organizationId) return null;
    return { accept: "application/json", authorization: `Bearer ${accessToken}`, "x-qautoai-organization-id": organizationId };
  }, []);

  useEffect(() => {
    async function load() {
      const headers = authHeaders();
      if (!headers) {
        setError("Log in or sign up to view dashboard data.");
        setLoading(false);
        return;
      }
      try {
        const projectsResponse = await fetch(`${apiBaseUrl}/projects`, { headers });
        if (!projectsResponse.ok) throw new Error(await readApiError(projectsResponse));
        const projects = (await projectsResponse.json()) as Project[];
        const savedProjectId = localStorage.getItem("qautoai.projectId");
        const project = projects.find((item) => item.id === savedProjectId) ?? projects[0];
        if (!project) return;

        persistSelectedProject(project.id);
        setProjectId(project.id);
        const [metricsResponse, executionsResponse, testCasesResponse, analysesResponse, reportsResponse] = await Promise.all([
          fetch(`${apiBaseUrl}/projects/${project.id}/dashboard`, { headers }),
          fetch(`${apiBaseUrl}/projects/${project.id}/executions`, { headers }),
          fetch(`${apiBaseUrl}/projects/${project.id}/test-cases`, { headers }),
          fetch(`${apiBaseUrl}/projects/${project.id}/ai-analysis`, { headers }),
          fetch(`${apiBaseUrl}/projects/${project.id}/release-reports`, { headers })
        ]);
        const responses = [metricsResponse, executionsResponse, testCasesResponse, analysesResponse, reportsResponse];
        const failedResponse = responses.find((response) => !response.ok);
        if (failedResponse) throw new Error(await readApiError(failedResponse));
        setMetrics((await metricsResponse.json()) as Metrics);
        setExecutions((await executionsResponse.json()) as Execution[]);
        setTestCases((await testCasesResponse.json()) as TestCase[]);
        setAnalyses((await analysesResponse.json()) as AIAnalysis[]);
        setReports((await reportsResponse.json()) as ReleaseReport[]);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Unable to load dashboard data.");
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [authHeaders]);

  const executionTrend = useMemo<ExecutionTrendDatum[]>(() => {
    const days = new Map<string, { passed: number; failed: number }>();
    for (const execution of executions) {
      const name = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(execution.created_at));
      const current = days.get(name) ?? { passed: 0, failed: 0 };
      current.passed += execution.passed_tests;
      current.failed += execution.failed_tests;
      days.set(name, current);
    }
    return [...days.entries()].reverse().map(([name, values]) => ({ name, ...values }));
  }, [executions]);
  const categoryData = useMemo<DistributionDatum[]>(() => {
    const categories = new Map<string, number>();
    for (const testCase of testCases) categories.set(testCase.category, (categories.get(testCase.category) ?? 0) + 1);
    return [...categories.entries()].map(([name, value]) => ({ name, value }));
  }, [testCases]);
  const browserData = useMemo<DistributionDatum[]>(() => {
    const browsers = new Map<string, number>();
    for (const execution of executions) for (const browser of execution.browsers) browsers.set(browser, (browsers.get(browser) ?? 0) + 1);
    return [...browsers.entries()].map(([name, value]) => ({ name, value }));
  }, [executions]);
  const suggestions = useMemo(() => analyses.map(analysisText).filter((text): text is string => Boolean(text)), [analyses]);
  const latestReport = reports[0];
  const statCards = metrics ? [
    { label: "Total tests", value: String(metrics.total_test_cases), detail: `${metrics.active_test_cases} active`, tone: "green" as const },
    { label: "Pass rate", value: metrics.pass_rate === null ? "No executions" : `${metrics.pass_rate}%`, detail: `${metrics.passed_tests} passed`, tone: "green" as const },
    { label: "Executed tests", value: String(metrics.total_executed_tests), detail: `${metrics.total_executions} runs`, tone: "cyan" as const },
    { label: "Failed tests", value: String(metrics.failed_tests), detail: "all executions", tone: "amber" as const },
    { label: "Open bugs", value: String(metrics.open_bug_reports), detail: `${metrics.total_bug_reports} total`, tone: "amber" as const },
    { label: "Run time", value: formatDuration(metrics.total_duration_seconds), detail: "all executions", tone: "cyan" as const }
  ] : [];

  return (
    <>
      <PageHeading eyebrow="Live command center" title="Quality data for your selected project." description="Monitor persisted test cases, execution results, browser usage, bug totals, release risk, and AI analyses from the QAutoAI API." />
      {error && <div className="mb-4 flex items-start gap-3 rounded-lg border border-red-400/25 bg-red-400/10 p-4 text-sm text-red-100"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
      {loading ? <Card><CardContent className="flex min-h-64 items-center justify-center gap-3 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading dashboard data...</CardContent></Card> : !projectId ? <EmptyState title="No project selected" description="Create a project from the website scanner or import an OpenAPI specification to populate this dashboard." /> : !metrics ? <EmptyState title="Dashboard data unavailable" description="The selected project could not be loaded from the API." kind="error" /> : <>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-6">{statCards.map((stat) => <StatCard key={stat.label} {...stat} />)}</div>
        <div className="mt-4 grid gap-4 xl:grid-cols-[1.4fr_0.9fr]">
          <Card><CardHeader><CardTitle>Execution trend</CardTitle></CardHeader><CardContent>{executionTrend.length ? <ExecutionTrend data={executionTrend} /> : <EmptyState title="No executions yet" description="Execution trend will appear after a connected execution worker records runs." />}</CardContent></Card>
          <Card><CardHeader><CardTitle>AI analyses</CardTitle></CardHeader><CardContent className="space-y-3">{suggestions.length ? suggestions.map((suggestion, index) => <div key={`${suggestion}-${index}`} className="flex gap-3 rounded-lg border border-border bg-white/[0.03] p-3"><Bot className="mt-0.5 h-4 w-4 shrink-0 text-primary" /><p className="text-sm leading-6 text-muted-foreground">{suggestion}</p></div>) : <p className="text-sm leading-6 text-muted-foreground">No persisted AI analyses are available for this project.</p>}</CardContent></Card>
        </div>
        <div className="mt-4 grid gap-4 xl:grid-cols-3">
          <Card><CardHeader><CardTitle>Test case categories</CardTitle></CardHeader><CardContent>{categoryData.length ? <CoverageBars data={categoryData} /> : <EmptyState title="No test cases yet" description="Generated and imported test cases will be grouped here." />}</CardContent></Card>
          <Card><CardHeader><CardTitle>Browser distribution</CardTitle></CardHeader><CardContent>{browserData.length ? <BrowserDistribution data={browserData} /> : <EmptyState title="No browser data yet" description="Browser distribution is recorded with execution results." />}</CardContent></Card>
          <Card><CardHeader><CardTitle>Release risk</CardTitle></CardHeader><CardContent>{latestReport ? <div className="rounded-lg border border-border bg-white/[0.03] p-4"><div className="flex items-center justify-between gap-3"><span className="text-sm text-muted-foreground">{latestReport.release}</span><Badge tone={latestReport.risk_score !== null && latestReport.risk_score !== undefined && latestReport.risk_score >= 70 ? "red" : "green"}>Latest report</Badge></div><div className="mt-5 text-5xl font-semibold">{latestReport.risk_score ?? "-"}</div><p className="mt-2 text-sm text-muted-foreground">Risk score</p></div> : <EmptyState title="No release report yet" description="Release risk appears after a report is created and persisted." />}</CardContent></Card>
        </div>
        <Card className="mt-4"><CardHeader className="flex flex-row items-center justify-between"><CardTitle>Recent executions</CardTitle><Button variant="ghost" size="sm" disabled>View all <ArrowUpRight className="h-4 w-4" /></Button></CardHeader><CardContent>{executions.length === 0 ? <EmptyState title="No executions recorded" description="Connect an execution worker to store browser and API runs for this project." /> : <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm"><thead className="text-muted-foreground"><tr className="border-b border-border"><th className="py-3 font-medium">Run</th><th className="py-3 font-medium">Branch</th><th className="py-3 font-medium">Status</th><th className="py-3 font-medium">Duration</th><th className="py-3 font-medium">Browsers</th></tr></thead><tbody>{executions.slice(0, 10).map((execution) => <tr key={execution.id} className="border-b border-border/70"><td className="py-3 font-medium">{execution.id.slice(0, 8)}</td><td className="py-3 text-muted-foreground">{execution.branch ?? "-"}</td><td className="py-3"><Badge tone={statusTone(execution.status)}>{execution.status}</Badge></td><td className="py-3 text-muted-foreground">{formatDuration(execution.duration_seconds)}</td><td className="py-3 text-muted-foreground">{execution.browsers.length ? execution.browsers.join(", ") : "-"}</td></tr>)}</tbody></table></div>}</CardContent></Card>
      </>}
    </>
  );
}
