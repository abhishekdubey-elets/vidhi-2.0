"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { Activity, GitBranch, GitPullRequest, Play, ShieldCheck, Workflow } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { useQuery } from "@/hooks/use-query";
import { keys, listExecutionPlans } from "@/lib/api/endpoints";
import type { ExecutionPlan, Page } from "@/lib/api/types";
import { MetricCard } from "@/components/dashboard/stat-card";
import { DataState, isBlocked } from "@/components/data-state";
import { PageHeading, RefreshControl } from "@/components/page-heading";
import { EmptyState } from "@/components/empty-state";
import { Badge, StatusChip } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { SkeletonMetricGrid, SkeletonTable } from "@/components/ui/skeleton";
import { Table, TableWrap, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatDuration, formatNumber, formatRelativeTime, formatSha, humanizeToken } from "@/lib/format";

const PAGE_SIZE = 25;

function riskTone(band: string | null) {
  if (band === "high") return "danger" as const;
  if (band === "medium") return "warning" as const;
  if (band === "low") return "success" as const;
  return "neutral" as const;
}

/**
 * Pipeline runs.
 *
 * Unlike the older list screens, this endpoint paginates server-side, so paging
 * and filtering are query parameters rather than client-side slicing.
 */
export default function PipelinesPage() {
  const { authenticated, projectId, isLoading: workspaceLoading } = useWorkspace();

  const [page, setPage] = React.useState(1);
  const [status, setStatus] = React.useState("all");
  const [trigger, setTrigger] = React.useState("all");

  // Narrowing the result set should return to the first page.
  React.useEffect(() => {
    setPage(1);
  }, [status, trigger]);

  const offset = (page - 1) * PAGE_SIZE;
  const cacheKey = projectId
    ? `${keys.executionPlans(projectId)}?${status}:${trigger}:${offset}`
    : null;

  const plans = useQuery<Page<ExecutionPlan>>(
    cacheKey,
    () => listExecutionPlans(projectId!, { limit: PAGE_SIZE, offset, status, trigger }),
    { enabled: Boolean(projectId), refetchInterval: 20_000 }
  );

  const items = React.useMemo(() => plans.data?.items ?? [], [plans.data]);
  const total = plans.data?.total ?? 0;

  const running = items.filter((plan) => plan.status === "running").length;
  const failed = items.filter((plan) => plan.status === "failed").length;
  const highRisk = items.filter((plan) => plan.risk_band === "high").length;

  const blockedProps = {
    authenticated,
    projectId: workspaceLoading ? undefined : projectId,
    error: plans.error,
    onRetry: plans.refetch,
    entity: "pipeline runs"
  };

  if (isBlocked(blockedProps) && !workspaceLoading) {
    return (
      <>
        <PageHeading eyebrow="Quality" title="Pipelines" description="Automated runs triggered by repository events." />
        <DataState {...blockedProps} />
      </>
    );
  }

  const loading = workspaceLoading || plans.isLoading;

  return (
    <>
      <PageHeading
        eyebrow="Quality"
        title="Pipelines"
        description="Every run QAutoAI started in response to a repository event, with the stages it executed and why."
        meta={
          total > 0 ? (
            <span className="text-2xs text-subtle-foreground">
              {formatNumber(total)} {total === 1 ? "run" : "runs"} recorded
            </span>
          ) : null
        }
        action={
          <RefreshControl updatedAt={plans.updatedAt} isValidating={plans.isValidating} onRefresh={plans.refetch} />
        }
      />

      {loading ? (
        <div className="space-y-4">
          <SkeletonMetricGrid count={4} />
          <SkeletonTable rows={8} columns={6} />
        </div>
      ) : total === 0 && status === "all" && trigger === "all" ? (
        <EmptyState
          kind="empty"
          icon={Workflow}
          title="No pipeline runs yet"
          description="A run starts automatically when a connected repository receives a push, pull request or release event. Connect a repository and install the GitHub App to begin."
          action={
            <Link
              href={"/integrations" as Route}
              className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-3.5 text-sm font-medium text-primary-foreground transition hover:bg-primary/90"
            >
              <GitBranch className="size-4" />
              Connect a repository
            </Link>
          }
          hint="Runs appear here without anyone pressing a button."
        />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard label="Runs" value={formatNumber(total)} icon={Workflow} tone="primary" detail="In this project" />
            <MetricCard
              label="In flight"
              value={formatNumber(running)}
              icon={Play}
              tone={running > 0 ? "info" : "neutral"}
              detail="On this page"
            />
            <MetricCard
              label="Failed"
              value={formatNumber(failed)}
              icon={Activity}
              tone={failed > 0 ? "danger" : "success"}
              detail="On this page"
            />
            <MetricCard
              label="High risk"
              value={formatNumber(highRisk)}
              icon={ShieldCheck}
              tone={highRisk > 0 ? "warning" : "success"}
              detail="Change sets scored 70+"
            />
          </div>

          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
              <Select
                value={status}
                onChange={(event) => setStatus(event.target.value)}
                aria-label="Filter by status"
                className="h-9 w-auto min-w-36 text-xs"
              >
                <option value="all">All statuses</option>
                <option value="running">Running</option>
                <option value="completed">Completed</option>
                <option value="failed">Failed</option>
                <option value="cancelled">Cancelled</option>
              </Select>
              <Select
                value={trigger}
                onChange={(event) => setTrigger(event.target.value)}
                aria-label="Filter by trigger"
                className="h-9 w-auto min-w-36 text-xs"
              >
                <option value="all">All triggers</option>
                <option value="pull_request">Pull request</option>
                <option value="push">Push</option>
                <option value="release">Release</option>
                <option value="tag">Tag</option>
              </Select>
              <p className="ml-auto text-xs text-muted-foreground">
                {formatNumber(total)} matching
              </p>
            </div>

            {items.length === 0 ? (
              <EmptyState
                bordered={false}
                compact
                kind="search"
                title="No runs match these filters"
                description="Widen the status or trigger filter to see more."
              />
            ) : (
              <>
                <TableWrap>
                  <Table>
                    <THead>
                      <TR className="hover:bg-transparent">
                        <TH>Run</TH>
                        <TH>Status</TH>
                        <TH>Trigger</TH>
                        <TH>Branch</TH>
                        <TH>Risk</TH>
                        <TH className="text-right">Duration</TH>
                      </TR>
                    </THead>
                    <TBody>
                      {items.map((plan) => (
                        <TR key={plan.id} className="cursor-pointer">
                          <TD>
                            <Link href={`/pipelines/${plan.id}` as Route} className="block">
                              <span className="block font-mono text-xs font-medium">{plan.id.slice(0, 8)}</span>
                              <span className="block text-2xs text-subtle-foreground">
                                {formatRelativeTime(plan.created_at)}
                              </span>
                            </Link>
                          </TD>
                          <TD>
                            <StatusChip status={plan.status} size="sm" />
                          </TD>
                          <TD>
                            <span className="inline-flex items-center gap-1.5 text-xs">
                              {plan.trigger === "pull_request" ? (
                                <GitPullRequest className="size-3 text-subtle-foreground" aria-hidden />
                              ) : (
                                <GitBranch className="size-3 text-subtle-foreground" aria-hidden />
                              )}
                              {humanizeToken(plan.trigger)}
                            </span>
                          </TD>
                          <TD>
                            <span className="block max-w-40 truncate text-xs">{plan.branch || "—"}</span>
                            {plan.commit_sha ? (
                              <code className="block font-mono text-2xs text-subtle-foreground">
                                {formatSha(plan.commit_sha)}
                              </code>
                            ) : null}
                          </TD>
                          <TD>
                            {plan.risk_band ? (
                              <Badge tone={riskTone(plan.risk_band)} size="sm">
                                {humanizeToken(plan.risk_band)}
                                {plan.risk_score !== null ? ` · ${plan.risk_score}` : ""}
                              </Badge>
                            ) : (
                              <span className="text-2xs text-subtle-foreground">Not scored</span>
                            )}
                          </TD>
                          <TD className="text-right">
                            <span className="text-xs tabular text-muted-foreground">
                              {plan.duration_ms !== null ? formatDuration(plan.duration_ms / 1000) : "—"}
                            </span>
                          </TD>
                        </TR>
                      ))}
                    </TBody>
                  </Table>
                </TableWrap>

                <Pagination
                  page={page}
                  pageCount={Math.max(1, Math.ceil(total / PAGE_SIZE))}
                  pageSize={PAGE_SIZE}
                  filteredCount={total}
                  onPageChange={setPage}
                />
              </>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
