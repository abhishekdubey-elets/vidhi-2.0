"use client";

import * as React from "react";
import {
  CheckCircle2,
  Clock3,
  Copy,
  GitBranch,
  Globe,
  ListFilter,
  Play,
  Timer,
  XCircle
} from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { useQuery } from "@/hooks/use-query";
import { useDataTable } from "@/hooks/use-data-table";
import { keys, listExecutions } from "@/lib/api/endpoints";
import type { Execution } from "@/lib/api/types";
import { buildBrowserDistribution, buildExecutionTrend, buildPassRateDelta } from "@/lib/analytics";
import { ExecutionTrendChart } from "@/components/charts/lazy";
import { DataState, isBlocked } from "@/components/data-state";
import { MetricCard } from "@/components/dashboard/stat-card";
import { PageHeading, RefreshControl } from "@/components/page-heading";
import { EmptyState } from "@/components/empty-state";
import { Badge, StatusChip } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DrawerContent } from "@/components/ui/dialog";
import { Progress, StackedProgress } from "@/components/ui/progress";
import { Pagination } from "@/components/ui/pagination";
import { SkeletonMetricGrid, SkeletonTable } from "@/components/ui/skeleton";
import { Table, TableWrap, TBody, TD, TH, THead, TR, SortableTH } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Toolbar } from "@/components/ui/toolbar";
import { useToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import {
  formatDateTime,
  formatDuration,
  formatNumber,
  formatPercent,
  formatRelativeTime,
  formatSha,
  humanizeToken,
  ratioToPercent
} from "@/lib/format";

type SortKey = "created_at" | "status" | "total_tests" | "passed_tests" | "failed_tests" | "duration_seconds" | "branch";

/**
 * Execution history.
 *
 * The API returns every execution in one unpaginated list, so filtering,
 * sorting and paging all run client-side over the fetched array.
 */
export default function ExecutionsPage() {
  const { authenticated, projectId, isLoading: workspaceLoading } = useWorkspace();
  const toast = useToast();

  const [statusTab, setStatusTab] = React.useState<"all" | "passing" | "failing" | "in_flight">("all");
  const [selected, setSelected] = React.useState<Execution | null>(null);

  const executions = useQuery<Execution[]>(
    projectId ? keys.executions(projectId) : null,
    () => listExecutions(projectId!),
    { enabled: Boolean(projectId) }
  );

  const rows = React.useMemo(() => executions.data ?? [], [executions.data]);

  // Tab acts as a coarse pre-filter; the toolbar narrows within it.
  const tabRows = React.useMemo(() => {
    if (statusTab === "all") return rows;
    return rows.filter((execution) => {
      const status = execution.status.toLowerCase();
      if (statusTab === "in_flight") {
        return ["running", "queued", "pending", "in_progress"].includes(status);
      }
      if (statusTab === "failing") return execution.failed_tests > 0 || status === "failed";
      return execution.failed_tests === 0 && !["failed", "error"].includes(status);
    });
  }, [rows, statusTab]);

  const table = useDataTable<Execution, SortKey>({
    rows: tabRows,
    getRowId: (row) => row.id,
    searchFields: (row) => [row.branch, row.commit_sha, row.status, row.id, ...row.browsers],
    sortAccessors: {
      created_at: (row) => new Date(row.created_at).getTime(),
      status: (row) => row.status,
      total_tests: (row) => row.total_tests,
      passed_tests: (row) => row.passed_tests,
      failed_tests: (row) => row.failed_tests,
      duration_seconds: (row) => row.duration_seconds,
      branch: (row) => row.branch ?? ""
    },
    initialSort: { key: "created_at", direction: "desc" },
    pageSize: 25
  });

  const trend = React.useMemo(() => buildExecutionTrend(rows, 30), [rows]);
  const browsers = React.useMemo(() => buildBrowserDistribution(rows), [rows]);
  const passRateDelta = React.useMemo(() => buildPassRateDelta(rows), [rows]);

  const totals = React.useMemo(() => {
    const passed = rows.reduce((sum, row) => sum + row.passed_tests, 0);
    const failed = rows.reduce((sum, row) => sum + row.failed_tests, 0);
    const duration = rows.reduce((sum, row) => sum + row.duration_seconds, 0);
    const executed = passed + failed;
    return {
      passed,
      failed,
      duration,
      passRate: executed > 0 ? (passed / executed) * 100 : null,
      averageDuration: rows.length > 0 ? duration / rows.length : 0
    };
  }, [rows]);

  const counts = React.useMemo(
    () => ({
      all: rows.length,
      passing: rows.filter((row) => row.failed_tests === 0 && !["failed", "error"].includes(row.status.toLowerCase())).length,
      failing: rows.filter((row) => row.failed_tests > 0 || row.status.toLowerCase() === "failed").length,
      in_flight: rows.filter((row) =>
        ["running", "queued", "pending", "in_progress"].includes(row.status.toLowerCase())
      ).length
    }),
    [rows]
  );

  const copyId = React.useCallback(
    async (id: string) => {
      try {
        await navigator.clipboard.writeText(id);
        toast.success("Execution ID copied");
      } catch {
        toast.error("Could not copy to clipboard");
      }
    },
    [toast]
  );

  const blockedProps = {
    authenticated,
    projectId: workspaceLoading ? undefined : projectId,
    error: executions.error,
    onRetry: executions.refetch,
    entity: "executions"
  };
  const blocked = isBlocked(blockedProps);

  if (blocked && !workspaceLoading) {
    return (
      <>
        <PageHeading eyebrow="Quality" title="Executions" description="Recorded test runs for this project." />
        <DataState {...blockedProps} />
      </>
    );
  }

  const loading = workspaceLoading || executions.isLoading;

  return (
    <>
      <PageHeading
        eyebrow="Quality"
        title="Executions"
        description="Every test run persisted for this project, with pass rates, durations and browser coverage."
        meta={
          rows.length > 0 ? (
            <span className="text-2xs text-subtle-foreground">
              {formatNumber(rows.length)} runs · last {formatRelativeTime(rows[0]?.created_at)}
            </span>
          ) : null
        }
        action={
          <RefreshControl
            updatedAt={executions.updatedAt}
            isValidating={executions.isValidating}
            onRefresh={executions.refetch}
          />
        }
      />

      {loading ? (
        <div className="space-y-4">
          <SkeletonMetricGrid count={4} />
          <SkeletonTable rows={8} columns={6} />
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          kind="empty"
          icon={Play}
          title="No executions recorded"
          description="Execution results are written by a connected test runner through POST /projects/{id}/executions. Once a run is persisted it appears here with its full pass/fail breakdown."
          hint={
            <span className="font-mono text-2xs">
              Waiting on an execution worker to report results
            </span>
          }
        />
      ) : (
        <div className="space-y-4">
          {/* Summary */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label="Pass rate"
              value={formatPercent(totals.passRate)}
              icon={CheckCircle2}
              tone="success"
              delta={passRateDelta ? { value: passRateDelta.delta, label: "pts" } : null}
              detail={`${formatNumber(totals.passed)} passed`}
              hint="Across every recorded execution. The delta compares the last 10 runs with the 10 before."
            />
            <MetricCard
              label="Failing tests"
              value={formatNumber(totals.failed)}
              icon={XCircle}
              tone={totals.failed > 0 ? "danger" : "success"}
              detail={`${formatNumber(counts.failing)} runs affected`}
            />
            <MetricCard
              label="Total runtime"
              value={formatDuration(totals.duration)}
              icon={Timer}
              tone="info"
              detail={`${formatDuration(totals.averageDuration)} average per run`}
            />
            <MetricCard
              label="Browsers"
              value={formatNumber(browsers.length)}
              icon={Globe}
              tone="primary"
              detail={browsers.map((browser) => browser.name).slice(0, 3).join(", ") || "None reported"}
            />
          </div>

          {/* Trend */}
          <Card>
            <CardHeader>
              <CardTitle>Run volume</CardTitle>
              <CardDescription>Tests passed and failed per day over the last 30 days.</CardDescription>
            </CardHeader>
            <CardContent className="p-4">
              <ExecutionTrendChart data={trend} height={220} />
            </CardContent>
          </Card>

          {/* Table */}
          <Card className="overflow-hidden">
            <div className="border-b border-border px-4 pt-3">
              <Tabs value={statusTab} onValueChange={(value) => setStatusTab(value as typeof statusTab)}>
                <TabsList className="border-b-0">
                  <TabsTrigger value="all" count={counts.all}>
                    All runs
                  </TabsTrigger>
                  <TabsTrigger value="passing" count={counts.passing}>
                    Passing
                  </TabsTrigger>
                  <TabsTrigger value="failing" count={counts.failing}>
                    Failing
                  </TabsTrigger>
                  <TabsTrigger value="in_flight" count={counts.in_flight}>
                    In flight
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            </div>

            <div className="border-b border-border p-3">
              <Toolbar
                search={table.search}
                onSearchChange={table.setSearch}
                searchPlaceholder="Search branch, commit or browser…"
                filters={[
                  {
                    key: "status",
                    label: "Status",
                    options: Array.from(new Set(rows.map((row) => row.status))).map((status) => ({
                      value: status,
                      label: humanizeToken(status),
                      count: rows.filter((row) => row.status === status).length
                    }))
                  }
                ]}
                activeFilters={table.filters}
                onFilterChange={table.setFilter}
                onReset={table.resetFilters}
                hasActiveFilters={table.hasActiveFilters}
              />
            </div>

            {table.rows.length === 0 ? (
              <EmptyState
                bordered={false}
                kind="search"
                icon={ListFilter}
                title="No runs match these filters"
                description="Adjust the search or status filter to widen the result set."
                action={
                  <Button variant="secondary" size="sm" onClick={table.resetFilters}>
                    Clear filters
                  </Button>
                }
              />
            ) : (
              <>
                <TableWrap>
                  <Table>
                    <THead>
                      <TR className="hover:bg-transparent">
                        <SortableTH
                          label="Run"
                          direction={table.directionFor("created_at")}
                          onSort={() => table.toggleSort("created_at")}
                        />
                        <SortableTH
                          label="Status"
                          direction={table.directionFor("status")}
                          onSort={() => table.toggleSort("status")}
                        />
                        <SortableTH
                          label="Branch"
                          direction={table.directionFor("branch")}
                          onSort={() => table.toggleSort("branch")}
                        />
                        <TH className="min-w-48">Results</TH>
                        <SortableTH
                          label="Failed"
                          align="right"
                          direction={table.directionFor("failed_tests")}
                          onSort={() => table.toggleSort("failed_tests")}
                        />
                        <SortableTH
                          label="Duration"
                          align="right"
                          direction={table.directionFor("duration_seconds")}
                          onSort={() => table.toggleSort("duration_seconds")}
                        />
                        <TH className="w-10" />
                      </TR>
                    </THead>
                    <TBody>
                      {table.rows.map((execution) => {
                        const executed = execution.passed_tests + execution.failed_tests;
                        return (
                          <TR
                            key={execution.id}
                            className="cursor-pointer"
                            onClick={() => setSelected(execution)}
                          >
                            <TD>
                              <div className="flex flex-col">
                                <span className="font-mono text-xs font-medium">
                                  {execution.id.slice(0, 8)}
                                </span>
                                <span className="text-2xs text-subtle-foreground">
                                  {formatRelativeTime(execution.created_at)}
                                </span>
                              </div>
                            </TD>
                            <TD>
                              <StatusChip status={execution.status} size="sm" />
                            </TD>
                            <TD>
                              <div className="flex items-center gap-1.5">
                                <GitBranch className="size-3 shrink-0 text-subtle-foreground" aria-hidden />
                                <span className="max-w-40 truncate text-xs">
                                  {execution.branch || "—"}
                                </span>
                              </div>
                              {execution.commit_sha ? (
                                <code className="mt-0.5 block font-mono text-2xs text-subtle-foreground">
                                  {formatSha(execution.commit_sha)}
                                </code>
                              ) : null}
                            </TD>
                            <TD>
                              <StackedProgress
                                size="xs"
                                className="max-w-44"
                                segments={[
                                  { value: execution.passed_tests, tone: "success", label: "Passed" },
                                  { value: execution.failed_tests, tone: "danger", label: "Failed" },
                                  { value: execution.skipped_tests, tone: "warning", label: "Skipped" }
                                ]}
                              />
                              <span className="mt-1 block text-2xs text-subtle-foreground tabular">
                                {formatNumber(execution.passed_tests)}/{formatNumber(executed)} passed
                                {execution.skipped_tests > 0
                                  ? ` · ${formatNumber(execution.skipped_tests)} skipped`
                                  : ""}
                              </span>
                            </TD>
                            <TD className="text-right">
                              <span
                                className={`text-xs font-medium tabular ${
                                  execution.failed_tests > 0 ? "text-danger" : "text-muted-foreground"
                                }`}
                              >
                                {formatNumber(execution.failed_tests)}
                              </span>
                            </TD>
                            <TD className="text-right">
                              <span className="text-xs tabular text-muted-foreground">
                                {formatDuration(execution.duration_seconds)}
                              </span>
                            </TD>
                            <TD>
                              <Tooltip content="Copy execution ID">
                                <Button
                                  variant="ghost"
                                  size="icon-xs"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    void copyId(execution.id);
                                  }}
                                  aria-label="Copy execution ID"
                                >
                                  <Copy />
                                </Button>
                              </Tooltip>
                            </TD>
                          </TR>
                        );
                      })}
                    </TBody>
                  </Table>
                </TableWrap>

                <Pagination
                  page={table.page}
                  pageCount={table.pageCount}
                  pageSize={table.pageSize}
                  filteredCount={table.filteredCount}
                  totalCount={table.totalCount}
                  onPageChange={table.setPage}
                  onPageSizeChange={table.setPageSize}
                />
              </>
            )}
          </Card>
        </div>
      )}

      <ExecutionDrawer execution={selected} onClose={() => setSelected(null)} onCopyId={copyId} />
    </>
  );
}

function ExecutionDrawer({
  execution,
  onClose,
  onCopyId
}: {
  execution: Execution | null;
  onClose: () => void;
  onCopyId: (id: string) => void;
}) {
  return (
    <Dialog open={Boolean(execution)} onOpenChange={(open) => !open && onClose()}>
      {execution ? (
        <DrawerContent aria-label="Execution detail">
          <div className="border-b border-border px-5 py-4 pr-12">
            <div className="flex items-center gap-2.5">
              <StatusChip status={execution.status} />
              <h2 className="font-mono text-sm font-semibold">{execution.id.slice(0, 12)}</h2>
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">
              <Clock3 className="mr-1 inline size-3" aria-hidden />
              {formatDateTime(execution.created_at)}
            </p>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto p-5">
            {/* Result composition */}
            <section>
              <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-subtle-foreground">
                Results
              </h3>
              <StackedProgress
                segments={[
                  { value: execution.passed_tests, tone: "success", label: "Passed" },
                  { value: execution.failed_tests, tone: "danger", label: "Failed" },
                  { value: execution.skipped_tests, tone: "warning", label: "Skipped" }
                ]}
              />
              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <DrawerStat label="Total" value={formatNumber(execution.total_tests)} />
                <DrawerStat label="Passed" value={formatNumber(execution.passed_tests)} tone="text-success" />
                <DrawerStat label="Failed" value={formatNumber(execution.failed_tests)} tone="text-danger" />
                <DrawerStat label="Skipped" value={formatNumber(execution.skipped_tests)} tone="text-warning" />
              </div>
              <div className="mt-3">
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">Pass rate</span>
                  <span className="font-medium tabular">
                    {formatPercent(
                      execution.passed_tests + execution.failed_tests > 0
                        ? ratioToPercent(
                            execution.passed_tests,
                            execution.passed_tests + execution.failed_tests
                          )
                        : null
                    )}
                  </span>
                </div>
                <Progress
                  value={ratioToPercent(
                    execution.passed_tests,
                    execution.passed_tests + execution.failed_tests
                  )}
                  tone={execution.failed_tests > 0 ? "warning" : "success"}
                />
              </div>
            </section>

            {/* Context */}
            <section>
              <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-subtle-foreground">
                Run context
              </h3>
              <dl className="divide-y divide-border rounded-lg border border-border">
                <DrawerRow label="Status" value={<StatusChip status={execution.status} size="sm" />} />
                <DrawerRow
                  label="Branch"
                  value={
                    execution.branch ? (
                      <span className="inline-flex items-center gap-1.5 text-xs">
                        <GitBranch className="size-3" aria-hidden />
                        {execution.branch}
                      </span>
                    ) : (
                      <span className="text-xs text-subtle-foreground">Not recorded</span>
                    )
                  }
                />
                <DrawerRow
                  label="Commit"
                  value={
                    execution.commit_sha ? (
                      <code className="font-mono text-xs">{execution.commit_sha}</code>
                    ) : (
                      <span className="text-xs text-subtle-foreground">Not recorded</span>
                    )
                  }
                />
                <DrawerRow label="Duration" value={<span className="text-xs tabular">{formatDuration(execution.duration_seconds)}</span>} />
                <DrawerRow
                  label="Browsers"
                  value={
                    execution.browsers.length > 0 ? (
                      <span className="flex flex-wrap justify-end gap-1">
                        {execution.browsers.map((browser) => (
                          <Badge key={browser} tone="info" size="sm">
                            {browser}
                          </Badge>
                        ))}
                      </span>
                    ) : (
                      <span className="text-xs text-subtle-foreground">None reported</span>
                    )
                  }
                />
                <DrawerRow label="Started" value={<span className="text-xs">{formatDateTime(execution.created_at)}</span>} />
                <DrawerRow label="Last updated" value={<span className="text-xs">{formatDateTime(execution.updated_at)}</span>} />
              </dl>
            </section>

            {/*
              Logs, artifacts and screenshots are not retrievable per execution:
              the API exposes no logs endpoint and no execution-scoped screenshot
              filter. Saying so beats rendering an empty "Artifacts" shell.
            */}
            <section>
              <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-subtle-foreground">
                Artifacts
              </h3>
              <div className="rounded-lg border border-dashed border-border bg-surface-2 p-4">
                <p className="text-xs text-muted-foreground">
                  Logs, screenshots and video for a single execution are not exposed by the API yet.
                  Screenshots are stored per project rather than per run, and there is no logs
                  endpoint.
                </p>
                <p className="mt-2 font-mono text-2xs text-subtle-foreground">
                  Needs: GET /executions/&#123;id&#125;/logs · GET /executions/&#123;id&#125;/screenshots
                </p>
              </div>
            </section>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-border bg-surface-2/50 px-5 py-3">
            <Button variant="secondary" size="sm" onClick={() => onCopyId(execution.id)}>
              <Copy />
              Copy ID
            </Button>
            <Button variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        </DrawerContent>
      ) : null}
    </Dialog>
  );
}

function DrawerStat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-md border border-border bg-surface-2 p-2.5">
      <p className={`text-lg font-semibold tabular ${tone ?? ""}`}>{value}</p>
      <p className="mt-0.5 text-2xs text-subtle-foreground">{label}</p>
    </div>
  );
}

function DrawerRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-3 py-2.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right">{value}</dd>
    </div>
  );
}
