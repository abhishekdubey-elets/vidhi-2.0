"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import {
  Activity,
  ArrowRight,
  Bug,
  CheckCircle2,
  Clock,
  FileBarChart,
  FlaskConical,
  GitBranch,
  Play,
  Server,
  Sparkles,
  Workflow,
  TriangleAlert
} from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { useQuery } from "@/hooks/use-query";
import {
  getDashboardMetrics,
  keys,
  listAiAnalysis,
  listBugReports,
  listExecutionPlans,
  listExecutions,
  listReleaseReports,
  listRepositories,
  listTestCases
} from "@/lib/api/endpoints";
import type {
  AIAnalysis,
  BugReport,
  DashboardMetrics,
  Execution,
  ExecutionPlan,
  Page,
  ReleaseReport,
  Repository,
  TestCase
} from "@/lib/api/types";
import {
  buildBrowserDistribution,
  buildBugTrend,
  buildDistribution,
  buildExecutionSparkline,
  buildExecutionTrend,
  buildFailingBranches,
  buildPassRateDelta,
  buildQualityScore
} from "@/lib/analytics";
import {
  BugTrendChart,
  DistributionBarChart,
  DonutChart,
  ExecutionTrendChart,
  PassRateChart
} from "@/components/charts/lazy";
import { MetricCard } from "@/components/dashboard/stat-card";
import { DataState, isBlocked } from "@/components/data-state";
import { PageHeading, RefreshControl } from "@/components/page-heading";
import { EmptyState } from "@/components/empty-state";
import { Badge, StatusChip } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress, ProgressRing, StackedProgress } from "@/components/ui/progress";
import { Segmented } from "@/components/ui/tabs";
import { SkeletonChart, SkeletonList, SkeletonMetricGrid } from "@/components/ui/skeleton";
import {
  formatCompact,
  formatDuration,
  formatNumber,
  formatPercent,
  formatRelativeTime,
  formatSha,
  humanizeToken
} from "@/lib/format";

/**
 * Executive overview.
 *
 * `/dashboard` returns lifetime totals only, so every trend on this page is
 * aggregated client-side from the executions, bug reports and pipeline runs the API
 * already returns. Where no comparison window exists yet, the delta is omitted
 * rather than rendered as zero.
 */
export default function DashboardPage() {
  const { authenticated, projectId, project, isLoading: workspaceLoading } = useWorkspace();
  const [range, setRange] = React.useState<"7" | "30" | "90">("30");
  const days = Number(range);

  const enabled = Boolean(projectId);

  const metrics = useQuery<DashboardMetrics>(
    projectId ? keys.dashboard(projectId) : null,
    () => getDashboardMetrics(projectId!),
    { enabled }
  );
  const executions = useQuery<Execution[]>(
    projectId ? keys.executions(projectId) : null,
    () => listExecutions(projectId!),
    { enabled }
  );
  const bugs = useQuery<BugReport[]>(
    projectId ? keys.bugReports(projectId) : null,
    () => listBugReports(projectId!),
    { enabled }
  );
  const testCases = useQuery<TestCase[]>(
    projectId ? keys.testCases(projectId) : null,
    () => listTestCases(projectId!),
    { enabled }
  );
  const plans = useQuery<Page<ExecutionPlan>>(
    projectId ? keys.executionPlans(projectId) : null,
    () => listExecutionPlans(projectId!, { limit: 10 }),
    { enabled }
  );
  const repositories = useQuery<Repository[]>(
    projectId ? keys.repositories(projectId) : null,
    () => listRepositories(projectId!),
    { enabled }
  );
  const reports = useQuery<ReleaseReport[]>(
    projectId ? keys.releaseReports(projectId) : null,
    () => listReleaseReports(projectId!),
    { enabled }
  );
  const analyses = useQuery<AIAnalysis[]>(
    projectId ? keys.aiAnalysis(projectId) : null,
    () => listAiAnalysis(projectId!),
    { enabled }
  );

  const executionRows = React.useMemo(() => executions.data ?? [], [executions.data]);
  const bugRows = React.useMemo(() => bugs.data ?? [], [bugs.data]);
  const testCaseRows = React.useMemo(() => testCases.data ?? [], [testCases.data]);
  const planRows = React.useMemo(() => plans.data?.items ?? [], [plans.data]);

  const executionTrend = React.useMemo(
    () => buildExecutionTrend(executionRows, days),
    [executionRows, days]
  );
  const bugTrend = React.useMemo(() => buildBugTrend(bugRows, days), [bugRows, days]);
  const browserSplit = React.useMemo(() => buildBrowserDistribution(executionRows), [executionRows]);
  const categorySplit = React.useMemo(
    () => buildDistribution(testCaseRows, (row) => row.category),
    [testCaseRows]
  );
  const failingBranches = React.useMemo(() => buildFailingBranches(executionRows), [executionRows]);
  const passRateDelta = React.useMemo(() => buildPassRateDelta(executionRows), [executionRows]);
  const sparkline = React.useMemo(() => buildExecutionSparkline(executionRows), [executionRows]);

  const quality = React.useMemo(
    () =>
      metrics.data
        ? buildQualityScore({
            passRate: metrics.data.pass_rate,
            openBugs: metrics.data.open_bug_reports,
            totalBugs: metrics.data.total_bug_reports,
            totalExecutions: metrics.data.total_executions
          })
        : null,
    [metrics.data]
  );

  const latestExecution = executionRows[0] ?? null;
  const latestPlan = planRows[0] ?? null;
  const latestReport = reports.data?.[0] ?? null;
  const openBugs = bugRows.filter((bug) => bug.status.toLowerCase() === "open");

  const refreshAll = React.useCallback(() => {
    void metrics.refetch();
    void executions.refetch();
    void bugs.refetch();
    void testCases.refetch();
    void plans.refetch();
    void repositories.refetch();
    void reports.refetch();
    void analyses.refetch();
  }, [metrics, executions, bugs, testCases, plans, repositories, reports, analyses]);

  const blockedProps = {
    authenticated,
    projectId: workspaceLoading ? undefined : projectId,
    error: metrics.error,
    onRetry: refreshAll,
    entity: "dashboard metrics"
  };
  const blocked = isBlocked(blockedProps);

  if (blocked && !workspaceLoading) {
    return (
      <>
        <PageHeading
          eyebrow="Overview"
          title="Dashboard"
          description="Quality signal across generation, execution and reporting."
        />
        <DataState {...blockedProps} />
      </>
    );
  }

  const loading = workspaceLoading || metrics.isLoading;
  const noActivity =
    !loading &&
    metrics.data?.total_executions === 0 &&
    metrics.data?.total_test_cases === 0 &&
    planRows.length === 0;

  return (
    <>
      <PageHeading
        eyebrow="Overview"
        title={project ? `${project.name} quality overview` : "Dashboard"}
        description="Aggregated from this project's pipeline runs, executions, test cases and reports."
        meta={
          latestExecution ? (
            <>
              <StatusChip status={latestExecution.status} />
              <span className="text-2xs text-subtle-foreground">
                Last run {formatRelativeTime(latestExecution.created_at)}
                {latestExecution.branch ? ` on ${latestExecution.branch}` : ""}
              </span>
            </>
          ) : null
        }
        action={
          <>
            <Segmented
              value={range}
              onChange={setRange}
              ariaLabel="Trend range"
              options={[
                { value: "7", label: "7d" },
                { value: "30", label: "30d" },
                { value: "90", label: "90d" }
              ]}
            />
            <RefreshControl
              updatedAt={metrics.updatedAt}
              isValidating={metrics.isValidating}
              onRefresh={refreshAll}
            />
          </>
        }
      />

      {loading ? (
        <div className="space-y-4">
          <SkeletonMetricGrid count={4} />
          <div className="grid gap-4 xl:grid-cols-3">
            <Card className="p-5 xl:col-span-2">
              <SkeletonChart />
            </Card>
            <Card className="p-5">
              <SkeletonList rows={4} />
            </Card>
          </div>
        </div>
      ) : noActivity ? (
        <EmptyState
          kind="empty"
          icon={Activity}
          title="No activity recorded yet"
          description="This project has no test cases, executions or pipeline runs. Connect a repository so pushes and pull requests trigger runs automatically, or generate tests from a requirement."
          action={
            <Link
              href={"/generator" as Route}
              className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-3.5 text-sm font-medium text-primary-foreground transition hover:bg-primary/90"
            >
              <Sparkles className="size-4" />
              Generate tests with AI
            </Link>
          }
          secondaryAction={
            <Link
              href={"/integrations" as Route}
              className="inline-flex h-9 items-center gap-2 rounded-md border border-border bg-surface-2 px-3.5 text-sm font-medium transition hover:bg-surface-3"
            >
              <GitBranch className="size-4" />
              Connect a repository
            </Link>
          }
        />
      ) : (
        <div className="space-y-4">
          {/* Headline metrics */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label="Pass rate"
              value={formatPercent(metrics.data?.pass_rate)}
              icon={CheckCircle2}
              tone="success"
              sparkline={sparkline}
              delta={passRateDelta ? { value: passRateDelta.delta, label: "pts" } : null}
              detail={
                metrics.data
                  ? `${formatCompact(metrics.data.passed_tests)} passed of ${formatCompact(metrics.data.total_executed_tests)}`
                  : undefined
              }
              hint="Lifetime pass rate across every recorded execution. The delta compares the last 10 runs with the 10 before them."
              href="/executions"
            />
            <MetricCard
              label="Executions"
              value={formatNumber(metrics.data?.total_executions ?? 0)}
              icon={Play}
              tone="info"
              detail={
                metrics.data ? `${formatDuration(metrics.data.total_duration_seconds)} total runtime` : undefined
              }
              href="/executions"
            />
            <MetricCard
              label="Test cases"
              value={formatNumber(metrics.data?.total_test_cases ?? 0)}
              icon={FlaskConical}
              tone="primary"
              detail={
                metrics.data ? `${formatNumber(metrics.data.active_test_cases)} marked active` : undefined
              }
              hint="Cases created by AI generation, OpenAPI import and repository analysis. New cases are stored as drafts."
              href="/generator"
            />
            <MetricCard
              label="Open bugs"
              value={formatNumber(metrics.data?.open_bug_reports ?? 0)}
              icon={Bug}
              tone={metrics.data?.open_bug_reports ? "danger" : "success"}
              detail={
                metrics.data ? `${formatNumber(metrics.data.total_bug_reports)} reported in total` : undefined
              }
            />
          </div>

          {/* Trends */}
          <div className="grid gap-4 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader
                action={
                  <Link
                    href={"/executions" as Route}
                    className="inline-flex items-center gap-1 text-xs text-muted-foreground transition hover:text-foreground"
                  >
                    All executions <ArrowRight className="size-3" />
                  </Link>
                }
              >
                <CardTitle>Execution trend</CardTitle>
                <CardDescription>Tests passed and failed per day over the last {days} days.</CardDescription>
              </CardHeader>
              <CardContent className="p-4">
                {executionTrend.length === 0 ? (
                  <EmptyState
                    bordered={false}
                    compact
                    kind="empty"
                    icon={Play}
                    title="No executions recorded"
                    description="Execution results appear here once a run is persisted for this project."
                  />
                ) : (
                  <ExecutionTrendChart data={executionTrend} />
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Quality score</CardTitle>
                <CardDescription>Composite of pass rate and open-bug ratio.</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col items-center justify-center gap-4 py-6">
                {quality ? (
                  <>
                    <ProgressRing
                      value={quality.score}
                      size={132}
                      strokeWidth={9}
                      tone={quality.score >= 80 ? "success" : quality.score >= 60 ? "warning" : "danger"}
                    >
                      <div className="text-center">
                        <p className="text-3xl font-semibold tabular">{quality.score}</p>
                        <p className="text-2xs text-subtle-foreground">out of 100</p>
                      </div>
                    </ProgressRing>
                    <div className="w-full space-y-2.5">
                      <ScoreRow label="Pass rate" weight="70%" value={quality.passComponent} />
                      <ScoreRow label="Bug resolution" weight="30%" value={quality.bugComponent} />
                    </div>
                  </>
                ) : (
                  <EmptyState
                    bordered={false}
                    compact
                    kind="empty"
                    icon={Activity}
                    title="Not enough data"
                    description="A quality score needs at least one recorded execution."
                  />
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 xl:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle>Pass rate over time</CardTitle>
                <CardDescription>Days without runs are left as gaps.</CardDescription>
              </CardHeader>
              <CardContent className="p-4">
                {executionTrend.length === 0 ? (
                  <EmptyState
                    bordered={false}
                    compact
                    kind="empty"
                    title="No runs yet"
                    description="Pass rate is plotted once executions exist."
                  />
                ) : (
                  <PassRateChart data={executionTrend} />
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Bugs reported</CardTitle>
                <CardDescription>Opened per day, plus the running total.</CardDescription>
              </CardHeader>
              <CardContent className="p-4">
                {bugTrend.length === 0 ? (
                  <EmptyState
                    bordered={false}
                    compact
                    kind="empty"
                    icon={Bug}
                    title="No bugs reported"
                    description="Bug reports created against this project appear here."
                  />
                ) : (
                  <BugTrendChart data={bugTrend} />
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Test case categories</CardTitle>
                <CardDescription>Distribution across generated suites.</CardDescription>
              </CardHeader>
              <CardContent className="p-4">
                {categorySplit.length === 0 ? (
                  <EmptyState
                    bordered={false}
                    compact
                    kind="empty"
                    icon={FlaskConical}
                    title="No test cases"
                    description="Generate or import tests to see their category split."
                  />
                ) : (
                  <DonutChart
                    data={categorySplit}
                    centerValue={formatCompact(testCaseRows.length)}
                    centerLabel="cases"
                  />
                )}
              </CardContent>
            </Card>
          </div>

          {/* Operational detail */}
          <div className="grid gap-4 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader
                action={
                  <Link
                    href={"/executions" as Route}
                    className="inline-flex items-center gap-1 text-xs text-muted-foreground transition hover:text-foreground"
                  >
                    View all <ArrowRight className="size-3" />
                  </Link>
                }
              >
                <CardTitle>Recent executions</CardTitle>
                <CardDescription>Most recent runs recorded for this project.</CardDescription>
              </CardHeader>
              <CardContent className="p-2">
                {executionRows.length === 0 ? (
                  <EmptyState
                    bordered={false}
                    compact
                    kind="empty"
                    icon={Play}
                    title="No executions"
                    description="Runs persisted through the API appear here."
                  />
                ) : (
                  <ul className="divide-y divide-border">
                    {executionRows.slice(0, 6).map((execution) => {
                      const executed = execution.passed_tests + execution.failed_tests;
                      return (
                        <li
                          key={execution.id}
                          className="flex items-center gap-3 px-3 py-3 transition hover:bg-surface-2/60"
                        >
                          <StatusChip status={execution.status} size="sm" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm font-medium">
                                {execution.branch || "unspecified branch"}
                              </span>
                              {execution.commit_sha ? (
                                <code className="rounded bg-surface-3 px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">
                                  {formatSha(execution.commit_sha)}
                                </code>
                              ) : null}
                            </div>
                            <div className="mt-1.5 flex items-center gap-2">
                              <StackedProgress
                                className="max-w-40"
                                size="xs"
                                segments={[
                                  { value: execution.passed_tests, tone: "success", label: "Passed" },
                                  { value: execution.failed_tests, tone: "danger", label: "Failed" },
                                  { value: execution.skipped_tests, tone: "warning", label: "Skipped" }
                                ]}
                              />
                              <span className="text-2xs text-subtle-foreground tabular">
                                {formatNumber(execution.passed_tests)}/{formatNumber(executed)} passed
                              </span>
                            </div>
                          </div>
                          <div className="hidden shrink-0 text-right sm:block">
                            <p className="text-xs tabular text-muted-foreground">
                              {formatDuration(execution.duration_seconds)}
                            </p>
                            <p className="text-2xs text-subtle-foreground">
                              {formatRelativeTime(execution.created_at)}
                            </p>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>

            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle>Connected sources</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 p-4">
                  <SourceRow
                    icon={GitBranch}
                    label="Repositories"
                    value={formatNumber(repositories.data?.length ?? 0)}
                    href="/repository-analysis"
                    empty={(repositories.data?.length ?? 0) === 0}
                    emptyLabel="Connect a repository"
                  />
                  <SourceRow
                    icon={Workflow}
                    label="Pipeline runs"
                    value={formatNumber(plans.data?.total ?? 0)}
                    href="/pipelines"
                    empty={(plans.data?.total ?? 0) === 0}
                    emptyLabel="Awaiting a repository event"
                  />
                  <SourceRow
                    icon={Sparkles}
                    label="AI analyses"
                    value={formatNumber(analyses.data?.length ?? 0)}
                    href="/generator"
                    empty={(analyses.data?.length ?? 0) === 0}
                    emptyLabel="Generate tests"
                  />
                  <SourceRow
                    icon={FileBarChart}
                    label="Release reports"
                    value={formatNumber(reports.data?.length ?? 0)}
                    href="/reports"
                    empty={(reports.data?.length ?? 0) === 0}
                    emptyLabel="Publish a report"
                  />
                </CardContent>
              </Card>

              {latestPlan ? (
                <Card>
                  <CardHeader action={<StatusChip status={latestPlan.status} size="sm" />}>
                    <CardTitle>Latest pipeline run</CardTitle>
                    <CardDescription className="truncate">
                      {humanizeToken(latestPlan.trigger)}
                      {latestPlan.branch ? ` on ${latestPlan.branch}` : ""}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3 p-4">
                    <dl className="space-y-2 text-xs">
                      {latestPlan.strategy ? (
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-muted-foreground">Strategy</dt>
                          <dd className="font-medium">{humanizeToken(latestPlan.strategy)}</dd>
                        </div>
                      ) : null}
                      {latestPlan.risk_band ? (
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-muted-foreground">Change risk</dt>
                          <dd>
                            <Badge
                              tone={
                                latestPlan.risk_band === "high"
                                  ? "danger"
                                  : latestPlan.risk_band === "medium"
                                    ? "warning"
                                    : "success"
                              }
                              size="sm"
                            >
                              {humanizeToken(latestPlan.risk_band)}
                              {latestPlan.risk_score !== null ? ` · ${latestPlan.risk_score}` : ""}
                            </Badge>
                          </dd>
                        </div>
                      ) : null}
                      {latestPlan.commit_sha ? (
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-muted-foreground">Commit</dt>
                          <dd className="font-mono">{formatSha(latestPlan.commit_sha)}</dd>
                        </div>
                      ) : null}
                      {latestPlan.duration_ms !== null ? (
                        <div className="flex items-center justify-between gap-2">
                          <dt className="text-muted-foreground">Duration</dt>
                          <dd className="tabular">{formatDuration(latestPlan.duration_ms / 1000)}</dd>
                        </div>
                      ) : null}
                    </dl>
                    {latestPlan.error_message ? (
                      <p className="rounded-md bg-danger/10 px-2.5 py-2 text-2xs leading-4 text-danger">
                        {latestPlan.error_message}
                      </p>
                    ) : null}
                    <Link
                      href={`/pipelines/${latestPlan.id}` as Route}
                      className="flex h-8 items-center justify-center rounded-md border border-border text-xs font-medium text-muted-foreground transition hover:bg-surface-3 hover:text-foreground"
                    >
                      View timeline
                    </Link>
                    <p className="text-2xs text-subtle-foreground">
                      Started {formatRelativeTime(latestPlan.created_at)}
                    </p>
                  </CardContent>
                </Card>
              ) : null}
            </div>
          </div>

          {/* Risk */}
          <div className="grid gap-4 xl:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle>Failures by branch</CardTitle>
                <CardDescription>Branch is the only grouping executions carry.</CardDescription>
              </CardHeader>
              <CardContent className="p-4">
                {failingBranches.length === 0 ? (
                  <EmptyState
                    bordered={false}
                    compact
                    kind="empty"
                    icon={CheckCircle2}
                    title="No failures recorded"
                    description="Every recorded execution passed."
                  />
                ) : (
                  <ul className="space-y-3">
                    {failingBranches.map((branch) => (
                      <li key={branch.name}>
                        <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                          <span className="truncate font-medium">{branch.name}</span>
                          <span className="shrink-0 tabular text-danger">
                            {formatNumber(branch.failed)} failed
                          </span>
                        </div>
                        <Progress value={branch.failureRate} size="sm" tone="danger" />
                        <p className="mt-1 text-2xs text-subtle-foreground tabular">
                          {branch.failureRate.toFixed(1)}% of {formatNumber(branch.total)} tests across{" "}
                          {branch.runs} {branch.runs === 1 ? "run" : "runs"}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Browser coverage</CardTitle>
                <CardDescription>Browsers recorded across executions.</CardDescription>
              </CardHeader>
              <CardContent className="p-4">
                {browserSplit.length === 0 ? (
                  <EmptyState
                    bordered={false}
                    compact
                    kind="empty"
                    icon={Server}
                    title="No browsers recorded"
                    description="Executions have not reported a browser matrix."
                  />
                ) : (
                  <DistributionBarChart data={browserSplit} horizontal height={200} />
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader
                action={
                  <Link
                    href={"/reports" as Route}
                    className="inline-flex items-center gap-1 text-xs text-muted-foreground transition hover:text-foreground"
                  >
                    All reports <ArrowRight className="size-3" />
                  </Link>
                }
              >
                <CardTitle>Open items</CardTitle>
                <CardDescription>Bugs awaiting resolution and the latest report.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 p-4">
                {openBugs.length === 0 && !latestReport ? (
                  <EmptyState
                    bordered={false}
                    compact
                    kind="empty"
                    icon={CheckCircle2}
                    title="Nothing outstanding"
                    description="No open bug reports for this project."
                  />
                ) : (
                  <>
                    {openBugs.slice(0, 4).map((bug) => (
                      <div key={bug.id} className="flex items-start gap-2.5">
                        <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium">{bug.title}</p>
                          <p className="text-2xs text-subtle-foreground">
                            {humanizeToken(bug.severity)} · {formatRelativeTime(bug.created_at)}
                          </p>
                        </div>
                      </div>
                    ))}
                    {latestReport ? (
                      <div className="border-t border-border pt-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium">{latestReport.release}</p>
                            <p className="text-2xs text-subtle-foreground">
                              <Clock className="mr-1 inline size-2.5" />
                              {formatRelativeTime(latestReport.created_at)}
                            </p>
                          </div>
                          {latestReport.risk_score !== null ? (
                            <Badge
                              tone={
                                latestReport.risk_score >= 70
                                  ? "danger"
                                  : latestReport.risk_score >= 40
                                    ? "warning"
                                    : "success"
                              }
                            >
                              Risk {latestReport.risk_score}
                            </Badge>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}

function ScoreRow({ label, weight, value }: { label: string; weight: string; value: number }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-2xs">
        <span className="text-muted-foreground">
          {label} <span className="text-subtle-foreground">({weight})</span>
        </span>
        <span className="font-medium tabular">{value}</span>
      </div>
      <Progress value={value} size="xs" tone={value >= 80 ? "success" : value >= 60 ? "warning" : "danger"} />
    </div>
  );
}

function SourceRow({
  icon: Icon,
  label,
  value,
  href,
  empty,
  emptyLabel
}: {
  icon: React.ElementType;
  label: string;
  value: string;
  href: string;
  empty: boolean;
  emptyLabel: string;
}) {
  return (
    <Link
      href={href as Route}
      className="group -mx-2 flex items-center gap-3 rounded-md p-2 transition hover:bg-surface-2"
    >
      <span className="grid size-8 shrink-0 place-items-center rounded-md bg-surface-3 text-muted-foreground">
        <Icon className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium">{label}</p>
        {empty ? (
          <p className="text-2xs text-primary">{emptyLabel}</p>
        ) : (
          <p className="text-2xs text-subtle-foreground">{value} connected</p>
        )}
      </div>
      <ArrowRight
        className="size-3.5 shrink-0 text-subtle-foreground opacity-0 transition group-hover:opacity-100"
        aria-hidden
      />
    </Link>
  );
}
