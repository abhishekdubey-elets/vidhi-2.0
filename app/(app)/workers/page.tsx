"use client";

import * as React from "react";
import { Activity, Box, CheckCircle2, Clock, Cpu, Play, RotateCw, Server, TriangleAlert } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { useQuery } from "@/hooks/use-query";
import { getSystemQueue, getSystemWorkers, keys } from "@/lib/api/endpoints";
import type { QueueMetrics, Worker, WorkersSummary } from "@/lib/api/types";
import { MetricCard } from "@/components/dashboard/stat-card";
import { DataState, isBlocked } from "@/components/data-state";
import { PageHeading, RefreshControl } from "@/components/page-heading";
import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SkeletonList, SkeletonMetricGrid } from "@/components/ui/skeleton";
import { formatNumber, formatRelativeTime } from "@/lib/format";

/** Poll fast enough to notice a worker going stale (heartbeat is every 5s). */
const POLL_MS = 5_000;

function livenessTone(liveness: string) {
  if (liveness === "alive") return "success" as const;
  if (liveness === "stale") return "danger" as const;
  return "neutral" as const;
}

/**
 * Workers and queue.
 *
 * Everything here is read from real state — worker heartbeats and the
 * `webhook_deliveries` queue. When no worker is running the page says so and
 * points at the command that starts one, rather than inventing activity.
 */
export default function WorkersPage() {
  const { authenticated, isLoading: workspaceLoading } = useWorkspace();

  // System endpoints are not project-scoped, but we gate on an authenticated
  // workspace so the page shares the app's auth/empty handling.
  const enabled = authenticated;

  const workers = useQuery<WorkersSummary>(
    enabled ? keys.systemWorkers() : null,
    () => getSystemWorkers(),
    { enabled, refetchInterval: POLL_MS }
  );
  const queue = useQuery<QueueMetrics>(
    enabled ? keys.systemQueue() : null,
    () => getSystemQueue(),
    { enabled, refetchInterval: POLL_MS }
  );

  const blockedProps = {
    authenticated,
    // System endpoints are not project-scoped, so `projectId` is intentionally
    // omitted (undefined) — the page must not block on project selection.
    projectId: undefined,
    error: workers.error ?? queue.error,
    onRetry: () => {
      void workers.refetch();
      void queue.refetch();
    },
    entity: "worker status"
  };

  if (isBlocked(blockedProps) && !workspaceLoading) {
    return (
      <>
        <PageHeading eyebrow="System" title="Workers" description="Worker health and queue throughput." />
        <DataState {...blockedProps} />
      </>
    );
  }

  const loading = workspaceLoading || (workers.isLoading && queue.isLoading);
  const q = queue.data;
  const workerList = workers.data?.workers ?? [];

  return (
    <>
      <PageHeading
        eyebrow="System"
        title="Workers"
        description="Live worker health and the webhook-delivery queue, read straight from heartbeats and delivery records."
        meta={
          workers.data ? (
            <span className="inline-flex items-center gap-1.5 text-2xs text-subtle-foreground">
              <span className="relative flex size-1.5">
                {workers.data.alive > 0 ? (
                  <span className="absolute inline-flex size-full animate-pulse-ring rounded-full bg-success opacity-70" />
                ) : null}
                <span
                  className={`relative inline-flex size-1.5 rounded-full ${
                    workers.data.alive > 0 ? "bg-success" : "bg-subtle-foreground"
                  }`}
                />
              </span>
              {workers.data.alive} of {workers.data.total} alive
            </span>
          ) : null
        }
        action={
          <RefreshControl
            updatedAt={workers.updatedAt}
            isValidating={workers.isValidating || queue.isValidating}
            onRefresh={() => {
              void workers.refetch();
              void queue.refetch();
            }}
          />
        }
      />

      {loading ? (
        <div className="space-y-4">
          <SkeletonMetricGrid count={6} />
          <SkeletonList rows={3} />
        </div>
      ) : (
        <div className="space-y-6">
          {/* Queue */}
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-foreground">Queue</h2>
            <div className="grid gap-4 sm:grid-cols-3 xl:grid-cols-6">
              <MetricCard label="Queued" value={formatNumber(q?.queued ?? 0)} icon={Clock} tone={(q?.queued ?? 0) > 0 ? "info" : "neutral"} detail="Awaiting a worker" />
              <MetricCard label="Running" value={formatNumber(q?.running ?? 0)} icon={Play} tone={(q?.running ?? 0) > 0 ? "info" : "neutral"} detail="In flight" />
              <MetricCard label="Completed" value={formatNumber(q?.completed ?? 0)} icon={CheckCircle2} tone="success" />
              <MetricCard label="Failed" value={formatNumber(q?.failed ?? 0)} icon={TriangleAlert} tone={(q?.failed ?? 0) > 0 ? "danger" : "success"} />
              <MetricCard label="Retried" value={formatNumber(q?.retried ?? 0)} icon={RotateCw} tone={(q?.retried ?? 0) > 0 ? "warning" : "neutral"} detail="Re-run after a crash" />
              <MetricCard label="Dead letters" value={formatNumber(q?.dead_letters ?? 0)} icon={TriangleAlert} tone={(q?.dead_letters ?? 0) > 0 ? "danger" : "neutral"} detail="Exhausted retries" />
            </div>
          </section>

          {/* Workers */}
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-foreground">Workers</h2>
            {workerList.length === 0 ? (
              <EmptyState
                kind="empty"
                icon={Server}
                title="No workers are registered"
                description="A worker records a heartbeat as soon as it starts. Start one (or several) and they appear here with live status."
                hint="Run `qautoai worker --concurrency 2` — or `qautoai dev`, which starts one for you."
              />
            ) : (
              <div className="grid gap-4 lg:grid-cols-2">
                {workerList.map((worker) => (
                  <WorkerCard key={worker.worker_id} worker={worker} />
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </>
  );
}

function WorkerCard({ worker }: { worker: Worker }) {
  const beat = worker.heartbeat_age_seconds;
  return (
    <Card>
      <CardHeader
        action={
          <Badge tone={livenessTone(worker.liveness)} size="pill">
            <span className="relative flex size-1.5">
              {worker.liveness === "alive" ? (
                <span className="absolute inline-flex size-full animate-pulse-ring rounded-full bg-success opacity-70" />
              ) : null}
              <span
                className={`relative inline-flex size-1.5 rounded-full ${
                  worker.liveness === "alive" ? "bg-success" : worker.liveness === "stale" ? "bg-danger" : "bg-subtle-foreground"
                }`}
              />
            </span>
            {worker.liveness}
          </Badge>
        }
      >
        <CardTitle className="flex items-center gap-2 font-mono text-sm">
          <Cpu className="size-4 text-muted-foreground" aria-hidden />
          {worker.worker_id}
        </CardTitle>
        <CardDescription>
          {worker.hostname ?? "unknown host"}
          {worker.pid ? ` · pid ${worker.pid}` : ""}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="rounded-md border border-border bg-surface-2 px-3 py-2">
          <p className="text-2xs text-subtle-foreground">Current task</p>
          <p className="truncate text-xs font-medium">
            {worker.current_task ?? <span className="text-subtle-foreground">Idle — waiting for work</span>}
          </p>
        </div>

        <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
          <Stat icon={Activity} label="Heartbeat" value={beat != null ? `${Math.round(beat)}s ago` : "—"} />
          <Stat icon={CheckCircle2} label="Jobs" value={formatNumber(worker.jobs_processed)} />
          <Stat
            icon={Box}
            label="Docker"
            value={worker.docker_available === true ? "Healthy" : worker.docker_available === false ? "Down" : "Unknown"}
            tone={worker.docker_available === true ? "text-success" : worker.docker_available === false ? "text-danger" : undefined}
          />
          <Stat
            icon={Cpu}
            label="CPU"
            value={worker.cpu_percent != null ? `${worker.cpu_percent.toFixed(0)}%` : "—"}
          />
          <Stat icon={Server} label="Memory" value={worker.memory_mb != null ? `${Math.round(worker.memory_mb)} MB` : "—"} />
          <Stat icon={Clock} label="Started" value={worker.started_at ? formatRelativeTime(worker.started_at) : "—"} />
        </dl>

        {worker.cpu_percent == null && worker.memory_mb == null ? (
          <p className="text-2xs text-subtle-foreground">CPU and memory need `psutil` installed in the worker environment.</p>
        ) : null}
        {worker.detail ? (
          <p className="rounded-md bg-danger/[0.07] px-2.5 py-1.5 text-2xs text-danger">{worker.detail}</p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function Stat({
  icon: Icon,
  label,
  value,
  tone
}: {
  icon: typeof Cpu;
  label: string;
  value: string;
  tone?: string;
}) {
  return (
    <div className="rounded-md border border-border bg-surface-2 px-2.5 py-1.5">
      <p className="flex items-center gap-1 text-2xs text-subtle-foreground">
        <Icon className="size-3" aria-hidden />
        {label}
      </p>
      <p className={`mt-0.5 text-xs font-medium tabular ${tone ?? ""}`}>{value}</p>
    </div>
  );
}
