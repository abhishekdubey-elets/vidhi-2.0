"use client";

import * as React from "react";
import {
  Box,
  CheckCircle2,
  CircleHelp,
  Cpu,
  Database,
  FlaskConical,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  Layers,
  Play,
  Server,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  Webhook,
  XCircle
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { useQuery } from "@/hooks/use-query";
import { getSystemDiagnostics, keys } from "@/lib/api/endpoints";
import type { DiagnosticCheck, DiagnosticStatus, DiagnosticsReport } from "@/lib/api/types";
import { DataState, isBlocked } from "@/components/data-state";
import { PageHeading, RefreshControl } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SkeletonList } from "@/components/ui/skeleton";
import { formatRelativeTime } from "@/lib/format";

const POLL_MS = 15_000;

const CHECK_ICON: Record<string, LucideIcon> = {
  database: Database,
  redis: Server,
  docker: Box,
  sandbox: ShieldCheck,
  playwright: FlaskConical,
  github: GitBranch,
  webhook: Webhook,
  worker: Cpu,
  queue: Layers,
  openai: Sparkles
};

const STATUS_META: Record<
  DiagnosticStatus,
  { Icon: LucideIcon; tone: "success" | "warning" | "danger" | "neutral"; label: string }
> = {
  ok: { Icon: CheckCircle2, tone: "success", label: "OK" },
  warn: { Icon: TriangleAlert, tone: "warning", label: "Attention" },
  error: { Icon: XCircle, tone: "danger", label: "Error" },
  unknown: { Icon: CircleHelp, tone: "neutral", label: "Unknown" }
};

const OVERALL_COPY: Record<DiagnosticStatus, { title: string; description: string }> = {
  ok: { title: "All systems operational", description: "Every subsystem the pipeline depends on is healthy." },
  warn: { title: "Degraded — needs attention", description: "The pipeline can run, but some subsystems are not fully healthy." },
  error: { title: "Not operational", description: "At least one required subsystem is down; pipeline runs will fail." },
  unknown: { title: "Status unknown", description: "One or more checks could not be evaluated." }
};

/**
 * System diagnostics.
 *
 * A single health report across every subsystem — database, Redis, Docker, the
 * sandbox, GitHub, the webhook, workers, the queue, OpenAI — plus when the last
 * push, pull request and execution actually happened. Each row is a real probe;
 * nothing is green without a check that passed.
 */
export default function DiagnosticsPage() {
  const { authenticated, isLoading: workspaceLoading } = useWorkspace();

  const report = useQuery<DiagnosticsReport>(
    authenticated ? keys.systemDiagnostics() : null,
    () => getSystemDiagnostics(),
    { enabled: authenticated, refetchInterval: POLL_MS }
  );

  const blockedProps = {
    authenticated,
    projectId: undefined,
    error: report.error,
    onRetry: report.refetch,
    entity: "diagnostics"
  };

  if (isBlocked(blockedProps) && !workspaceLoading) {
    return (
      <>
        <PageHeading eyebrow="System" title="Diagnostics" description="End-to-end subsystem health." />
        <DataState {...blockedProps} />
      </>
    );
  }

  const data = report.data;
  const overall = data ? STATUS_META[data.status] : STATUS_META.unknown;
  const overallCopy = data ? OVERALL_COPY[data.status] : OVERALL_COPY.unknown;

  return (
    <>
      <PageHeading
        eyebrow="System"
        title="Diagnostics"
        description="Live health of every subsystem the autonomous pipeline depends on, each backed by a real probe."
        action={
          <RefreshControl updatedAt={report.updatedAt} isValidating={report.isValidating} onRefresh={report.refetch} />
        }
      />

      {workspaceLoading || report.isLoading ? (
        <SkeletonList rows={8} />
      ) : !data ? (
        <SkeletonList rows={8} />
      ) : (
        <div className="space-y-4">
          {/* Overall */}
          <Card>
            <CardContent className="flex items-center gap-3.5 py-4">
              <span
                className={`grid size-10 shrink-0 place-items-center rounded-full ${
                  data.status === "ok"
                    ? "bg-success/12 text-success"
                    : data.status === "error"
                      ? "bg-danger/12 text-danger"
                      : data.status === "warn"
                        ? "bg-warning/12 text-warning"
                        : "bg-surface-3 text-muted-foreground"
                }`}
              >
                <overall.Icon className="size-5" aria-hidden />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold">{overallCopy.title}</p>
                <p className="text-xs text-muted-foreground">{overallCopy.description}</p>
              </div>
              <Badge tone={overall.tone} size="pill" className="ml-auto shrink-0">
                {overall.label}
              </Badge>
            </CardContent>
          </Card>

          {/* Checks */}
          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle>Subsystems</CardTitle>
            </CardHeader>
            <ul className="divide-y divide-border">
              {data.checks.map((check) => (
                <CheckRow key={check.key} check={check} />
              ))}
            </ul>
          </Card>

          {/* Last activity */}
          <Card>
            <CardHeader>
              <CardTitle>Recent activity</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-3">
              <Activity icon={GitCommitHorizontal} label="Last push" at={data.last_activity.last_push} />
              <Activity icon={GitPullRequest} label="Last pull request" at={data.last_activity.last_pull_request} />
              <Activity icon={Play} label="Last execution" at={data.last_activity.last_execution} />
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}

function CheckRow({ check }: { check: DiagnosticCheck }) {
  const Icon = CHECK_ICON[check.key] ?? Server;
  const meta = STATUS_META[check.status];
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-md bg-surface-2 text-muted-foreground">
        <Icon className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">{check.label}</span>
          {check.value ? (
            <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-2xs text-muted-foreground">
              {check.value}
            </code>
          ) : null}
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">{check.detail}</p>
      </div>
      <Badge tone={meta.tone} size="sm" className="mt-0.5 shrink-0 gap-1">
        <meta.Icon className="size-3" aria-hidden />
        {meta.label}
      </Badge>
    </li>
  );
}

function Activity({ icon: Icon, label, at }: { icon: LucideIcon; label: string; at: string | null }) {
  return (
    <div className="rounded-md border border-border bg-surface-2 px-3 py-2.5">
      <p className="flex items-center gap-1.5 text-2xs text-subtle-foreground">
        <Icon className="size-3" aria-hidden />
        {label}
      </p>
      <p className="mt-0.5 text-sm font-medium" title={at ?? undefined}>
        {at ? formatRelativeTime(at) : <span className="text-subtle-foreground">Never</span>}
      </p>
    </div>
  );
}
