"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { Bell, Bug, Play, Sparkles, Workflow } from "lucide-react";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { useQuery } from "@/hooks/use-query";
import { keys, listAiAnalysis, listBugReports, listExecutionPlans, listExecutions } from "@/lib/api/endpoints";
import type { AIAnalysis, BugReport, Execution, ExecutionPlan, Page } from "@/lib/api/types";
import { StatusDot } from "@/components/ui/badge";
import { SkeletonList } from "@/components/ui/skeleton";
import { Dropdown, DropdownContent, DropdownTrigger } from "@/components/ui/dropdown";
import { formatRelativeTime, humanizeToken } from "@/lib/format";

/**
 * There is no notifications endpoint in this API — the `notifications` table
 * exists but nothing exposes it. Rather than invent alerts, this panel composes
 * a genuine activity feed from records the backend does return, and says so.
 */

type ActivityItem = {
  id: string;
  kind: "execution" | "pipeline" | "bug" | "analysis";
  title: string;
  detail: string;
  timestamp: string;
  status?: string;
  href: string;
  /** Failures and open bugs drive the unread count on the bell. */
  attention: boolean;
};

const kindIcon = {
  execution: Play,
  pipeline: Workflow,
  bug: Bug,
  analysis: Sparkles
} as const;

function buildActivity(
  executions: Execution[] | undefined,
  plans: ExecutionPlan[] | undefined,
  bugs: BugReport[] | undefined,
  analyses: AIAnalysis[] | undefined
): ActivityItem[] {
  const items: ActivityItem[] = [];

  executions?.slice(0, 10).forEach((execution) => {
    const failed = execution.failed_tests > 0 || execution.status.toLowerCase() === "failed";
    items.push({
      id: `execution-${execution.id}`,
      kind: "execution",
      title: failed
        ? `Execution failed — ${execution.failed_tests} failing`
        : `Execution ${humanizeToken(execution.status).toLowerCase()}`,
      detail: [execution.branch, `${execution.total_tests} tests`].filter(Boolean).join(" · "),
      timestamp: execution.created_at,
      status: execution.status,
      href: "/executions",
      attention: failed
    });
  });

  plans?.slice(0, 5).forEach((plan) => {
    const failed = plan.status === "failed";
    items.push({
      id: `plan-${plan.id}`,
      kind: "pipeline",
      title: failed ? "Pipeline run failed" : `Pipeline ${humanizeToken(plan.status).toLowerCase()}`,
      detail: [humanizeToken(plan.trigger), plan.branch].filter(Boolean).join(" · "),
      timestamp: plan.created_at,
      status: plan.status,
      href: `/pipelines/${plan.id}`,
      attention: failed || plan.risk_band === "high"
    });
  });

  bugs?.slice(0, 5).forEach((bug) => {
    items.push({
      id: `bug-${bug.id}`,
      kind: "bug",
      title: bug.title,
      detail: `${humanizeToken(bug.severity)} severity`,
      timestamp: bug.created_at,
      status: bug.status,
      href: "/executions",
      attention: bug.status.toLowerCase() === "open"
    });
  });

  analyses?.slice(0, 5).forEach((analysis) => {
    items.push({
      id: `analysis-${analysis.id}`,
      kind: "analysis",
      title: humanizeToken(analysis.kind),
      detail: typeof analysis.output?.summary === "string" ? analysis.output.summary : "Analysis completed",
      timestamp: analysis.created_at,
      href: analysis.kind.includes("repository") ? "/repository-analysis" : "/generator",
      attention: false
    });
  });

  return items
    .sort((left, right) => new Date(right.timestamp).getTime() - new Date(left.timestamp).getTime())
    .slice(0, 15);
}

export function ActivityPanel() {
  const { projectId } = useWorkspace();
  const [open, setOpen] = React.useState(false);
  const enabled = Boolean(projectId) && open;

  // Only fetched once the panel is opened — the bell should not cost four
  // requests on every page load.
  const executions = useQuery<Execution[]>(
    projectId ? keys.executions(projectId) : null,
    () => listExecutions(projectId!),
    { enabled }
  );
  const plans = useQuery<Page<ExecutionPlan>>(
    projectId ? keys.executionPlans(projectId) : null,
    () => listExecutionPlans(projectId!, { limit: 5 }),
    { enabled }
  );
  const bugs = useQuery<BugReport[]>(
    projectId ? keys.bugReports(projectId) : null,
    () => listBugReports(projectId!),
    { enabled }
  );
  const analyses = useQuery<AIAnalysis[]>(
    projectId ? keys.aiAnalysis(projectId) : null,
    () => listAiAnalysis(projectId!),
    { enabled }
  );

  const items = React.useMemo(
    () => buildActivity(executions.data, plans.data?.items, bugs.data, analyses.data),
    [executions.data, plans.data, bugs.data, analyses.data]
  );

  const attentionCount = items.filter((item) => item.attention).length;
  const loading = enabled && executions.isLoading && plans.isLoading && bugs.isLoading;

  return (
    <Dropdown open={open} onOpenChange={setOpen}>
      <DropdownTrigger asChild>
        <button
          type="button"
          aria-label={attentionCount > 0 ? `Activity, ${attentionCount} needing attention` : "Activity"}
          className="relative grid size-9 place-items-center rounded-md text-muted-foreground transition hover:bg-surface-3 hover:text-foreground data-[state=open]:bg-surface-3 data-[state=open]:text-foreground"
        >
          <Bell className="size-4" />
          {attentionCount > 0 ? (
            <span className="absolute right-1.5 top-1.5 grid min-w-4 place-items-center rounded-full bg-danger px-1 text-[0.5625rem] font-semibold leading-4 text-danger-foreground">
              {attentionCount > 9 ? "9+" : attentionCount}
            </span>
          ) : null}
        </button>
      </DropdownTrigger>

      <DropdownContent align="end" className="w-[22rem] p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <p className="text-sm font-semibold">Recent activity</p>
          {attentionCount > 0 ? (
            <span className="text-2xs font-medium text-danger">{attentionCount} need attention</span>
          ) : null}
        </div>

        <div className="max-h-96 overflow-y-auto">
          {!projectId ? (
            <p className="px-4 py-10 text-center text-xs text-muted-foreground">
              Select a project to see its activity.
            </p>
          ) : loading ? (
            <div className="p-3">
              <SkeletonList rows={3} />
            </div>
          ) : items.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <p className="text-sm text-muted-foreground">No activity yet</p>
              <p className="mt-1 text-xs text-subtle-foreground">
                Pipeline runs, executions and analyses appear here as they happen.
              </p>
            </div>
          ) : (
            <ul className="p-1.5">
              {items.map((item) => {
                const Icon = kindIcon[item.kind];
                return (
                  <li key={item.id}>
                    <Link
                      href={item.href as Route}
                      onClick={() => setOpen(false)}
                      className="flex items-start gap-3 rounded-md px-2.5 py-2.5 transition hover:bg-surface-3"
                    >
                      <span
                        className={cn(
                          "mt-0.5 grid size-7 shrink-0 place-items-center rounded-md",
                          item.attention ? "bg-danger/10 text-danger" : "bg-surface-3 text-muted-foreground"
                        )}
                      >
                        <Icon className="size-3.5" aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          {item.status ? <StatusDot status={item.status} /> : null}
                          <span className="truncate text-xs font-medium text-foreground">{item.title}</span>
                        </span>
                        <span className="mt-0.5 block truncate text-2xs text-subtle-foreground">
                          {item.detail}
                        </span>
                        <span className="mt-0.5 block text-2xs text-subtle-foreground">
                          {formatRelativeTime(item.timestamp)}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="border-t border-border px-4 py-2.5">
          <p className="text-2xs leading-4 text-subtle-foreground">
            Composed from this project&apos;s pipeline runs, executions and reports. Push notifications
            require the notifications API.
          </p>
          <Link
            href={"/executions" as Route}
            onClick={() => setOpen(false)}
            className="mt-1.5 flex h-8 w-full items-center justify-center rounded-md text-xs font-medium text-muted-foreground transition hover:bg-surface-3 hover:text-foreground"
          >
            View all executions
          </Link>
        </div>
      </DropdownContent>
    </Dropdown>
  );
}
