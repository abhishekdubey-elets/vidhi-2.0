"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { Route } from "next";
import {
  ArrowLeft,
  Box,
  FileArchive,
  Gauge,
  GitBranch,
  ListTree,
  ScrollText,
  ShieldCheck,
  Terminal,
  TriangleAlert
} from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { useQuery } from "@/hooks/use-query";
import {
  getExecutionPlan,
  getExecutionTimeline,
  keys,
  listExecutionPlanArtifacts,
  listExecutionPlanLogs
} from "@/lib/api/endpoints";
import type {
  ExecutionArtifact,
  ExecutionLogEntry,
  ExecutionPlanDetail,
  ExecutionTimeline,
  Page
} from "@/lib/api/types";
import { ExecutionTimelineView } from "@/components/pipeline/timeline";
import { DataState, isBlocked } from "@/components/data-state";
import { PageHeading, RefreshControl } from "@/components/page-heading";
import { EmptyState } from "@/components/empty-state";
import { Badge, StatusChip } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox, Select } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { SkeletonList } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { formatBytes, formatDateTime, formatDuration, formatNumber, formatRelativeTime, formatSha, humanizeToken } from "@/lib/format";

/** A run still in flight is polled; a finished one is not. */
const LIVE_POLL_MS = 5_000;

export default function PipelineDetailPage() {
  const params = useParams<{ planId: string }>();
  const planId = params?.planId;
  const { authenticated, projectId, isLoading: workspaceLoading } = useWorkspace();

  const enabled = Boolean(projectId && planId);

  const plan = useQuery<ExecutionPlanDetail>(
    projectId && planId ? keys.executionPlan(projectId, planId) : null,
    () => getExecutionPlan(projectId!, planId!),
    { enabled }
  );

  const isLive = plan.data?.status === "running" || plan.data?.status === "pending";

  const timeline = useQuery<ExecutionTimeline>(
    projectId && planId ? keys.executionTimeline(projectId, planId) : null,
    () => getExecutionTimeline(projectId!, planId!),
    { enabled, refetchInterval: isLive ? LIVE_POLL_MS : undefined }
  );

  const blockedProps = {
    authenticated,
    projectId: workspaceLoading ? undefined : projectId,
    error: plan.error,
    onRetry: plan.refetch,
    entity: "this pipeline run"
  };

  if (isBlocked(blockedProps) && !workspaceLoading) {
    return (
      <>
        <BackLink />
        <PageHeading eyebrow="Quality" title="Pipeline run" description="Stage-by-stage record of one run." />
        <DataState {...blockedProps} />
      </>
    );
  }

  const detail = plan.data;
  const summary = timeline.data?.summary ?? {};

  return (
    <>
      <BackLink />

      <PageHeading
        eyebrow="Quality"
        title={detail ? `Run ${detail.id.slice(0, 8)}` : "Pipeline run"}
        description="Every stage this run executed, the environment it used, and what it produced."
        meta={
          detail ? (
            <>
              <StatusChip status={detail.status} />
              <span className="inline-flex items-center gap-1.5 text-2xs text-subtle-foreground">
                <GitBranch className="size-3" aria-hidden />
                {detail.branch || "unspecified branch"}
                {detail.commit_sha ? ` · ${formatSha(detail.commit_sha)}` : ""}
              </span>
              <span className="text-2xs text-subtle-foreground">
                {humanizeToken(detail.trigger)} · {formatRelativeTime(detail.created_at)}
              </span>
              {isLive ? (
                <Badge tone="info" size="sm">
                  <span className="relative flex size-1.5">
                    <span className="absolute inline-flex size-full animate-pulse-ring rounded-full bg-info opacity-70" />
                    <span className="relative inline-flex size-1.5 rounded-full bg-info" />
                  </span>
                  Live
                </Badge>
              ) : null}
            </>
          ) : null
        }
        action={
          <RefreshControl
            updatedAt={timeline.updatedAt}
            isValidating={timeline.isValidating}
            onRefresh={() => {
              void plan.refetch();
              void timeline.refetch();
            }}
          />
        }
      />

      {plan.isLoading || workspaceLoading ? (
        <SkeletonList rows={5} />
      ) : !detail ? (
        <EmptyState kind="empty" title="Run not found" description="This pipeline run no longer exists." />
      ) : (
        <div className="space-y-4">
          {/* Progress across the recorded stages. */}
          <Card>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Stat label="Stages" value={`${summary.steps_completed ?? 0}/${summary.steps ?? 0}`} />
                  <Stat
                    label="Duration"
                    value={detail.duration_ms !== null ? formatDuration(detail.duration_ms / 1000) : "—"}
                  />
                  <Stat
                    label="Risk"
                    value={detail.risk_score !== null ? `${detail.risk_score}` : "—"}
                    hint={detail.risk_band ? humanizeToken(detail.risk_band) : undefined}
                  />
                  <Stat label="Strategy" value={detail.strategy ? humanizeToken(detail.strategy) : "—"} />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {summary.isolated ? (
                    <Badge tone="success" size="pill">
                      <ShieldCheck className="size-3" />
                      Ran isolated
                    </Badge>
                  ) : (
                    <Badge tone="warning" size="pill">
                      <ShieldCheck className="size-3" />
                      Not isolated
                    </Badge>
                  )}
                  {(summary.leaked_sandboxes ?? 0) > 0 ? (
                    <Badge tone="danger" size="pill">
                      {summary.leaked_sandboxes} sandbox not cleaned up
                    </Badge>
                  ) : null}
                </div>
              </div>

              <Progress
                value={summary.steps ? ((summary.steps_completed ?? 0) / summary.steps) * 100 : 0}
                tone={summary.steps_failed ? "danger" : isLive ? "info" : "success"}
                label="Stage progress"
              />

              {detail.error_message ? (
                <p className="rounded-md border border-danger/25 bg-danger/[0.07] px-3 py-2 font-mono text-2xs leading-5 text-danger">
                  {detail.error_message}
                </p>
              ) : null}
            </CardContent>
          </Card>

          <Tabs defaultValue="timeline">
            <TabsList>
              <TabsTrigger value="timeline" count={summary.entries}>
                <ListTree />
                Timeline
              </TabsTrigger>
              <TabsTrigger value="analysis">
                <Gauge />
                Analysis
              </TabsTrigger>
              <TabsTrigger value="logs">
                <Terminal />
                Logs
              </TabsTrigger>
              <TabsTrigger value="sandbox" count={detail.sandbox_sessions.length}>
                <Box />
                Environment
              </TabsTrigger>
              <TabsTrigger value="artifacts">
                <FileArchive />
                Artifacts
              </TabsTrigger>
            </TabsList>

            <TabsContent value="timeline" className="mt-4">
              <Card>
                <CardHeader>
                  <CardTitle>Execution timeline</CardTitle>
                  <CardDescription>
                    Stages, environments and log lines in the order they happened.
                    {isLive ? " Updating live." : ""}
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {timeline.isLoading ? (
                    <SkeletonList rows={4} />
                  ) : (
                    <ExecutionTimelineView entries={timeline.data?.entries ?? []} />
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="analysis" className="mt-4">
              <AnalysisPanel plan={detail} />
            </TabsContent>

            <TabsContent value="logs" className="mt-4">
              <LogPanel projectId={projectId!} planId={planId!} live={isLive} />
            </TabsContent>

            <TabsContent value="sandbox" className="mt-4">
              <SandboxPanel plan={detail} />
            </TabsContent>

            <TabsContent value="artifacts" className="mt-4">
              <ArtifactPanel projectId={projectId!} planId={planId!} />
            </TabsContent>
          </Tabs>
        </div>
      )}
    </>
  );
}

function BackLink() {
  return (
    <Link
      href={"/pipelines" as Route}
      className="mb-3 inline-flex items-center gap-1.5 text-xs text-muted-foreground transition hover:text-foreground"
    >
      <ArrowLeft className="size-3.5" />
      All pipeline runs
    </Link>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-md border border-border bg-surface-2 px-3 py-2">
      <p className="text-2xs text-subtle-foreground">{label}</p>
      <p className="text-sm font-semibold tabular">
        {value}
        {hint ? <span className="ml-1 text-2xs font-normal text-subtle-foreground">{hint}</span> : null}
      </p>
    </div>
  );
}

function qualityTone(band: string | null | undefined) {
  if (band === "good") return "success" as const;
  if (band === "fair") return "warning" as const;
  return "danger" as const;
}

function riskTone(band: string | null | undefined) {
  if (band === "high") return "danger" as const;
  if (band === "medium") return "warning" as const;
  if (band === "low") return "success" as const;
  return "neutral" as const;
}

function confidenceTone(confidence: string) {
  if (confidence === "high") return "success" as const;
  if (confidence === "low") return "neutral" as const;
  return "warning" as const;
}

/**
 * What the autonomous engineer concluded about this change: how much it was
 * de-risked (quality), what it touched (impact), and which tests it chose to run
 * and where coverage is thin (selection). Everything shown is read straight from
 * the plan — empty sections say so rather than inventing a conclusion.
 */
function AnalysisPanel({ plan }: { plan: ExecutionPlanDetail }) {
  const impact = plan.impact ?? {};
  const selection = plan.selection ?? {};
  const quality = plan.quality;

  const concerns = Object.entries(impact.concerns ?? {});
  const gaps = selection.gaps ?? [];
  const selected = selection.selected ?? [];
  const components = quality?.components?.components ?? [];

  const hasAnything =
    quality || concerns.length > 0 || gaps.length > 0 || selected.length > 0 || Boolean(impact.summary);

  if (!hasAnything) {
    return (
      <EmptyState
        kind="empty"
        icon={Gauge}
        title="No analysis recorded"
        description="This run did not reach the impact-analysis stage, so there is no change assessment, test selection or quality score to show."
      />
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {quality ? (
        <Card className="lg:col-span-2">
          <CardHeader action={<Badge tone={qualityTone(quality.band)} size="pill">{humanizeToken(quality.band)}</Badge>}>
            <CardTitle>Quality score</CardTitle>
            {quality.summary ? <CardDescription>{quality.summary}</CardDescription> : null}
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-baseline gap-1">
              <span className="text-3xl font-semibold tabular">{quality.score}</span>
              <span className="text-sm text-subtle-foreground">/ 100</span>
            </div>
            {components.length > 0 ? (
              <div className="space-y-2.5">
                {components.map((component) => (
                  <div key={component.name}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="font-medium">{humanizeToken(component.name)}</span>
                      <span className="tabular text-muted-foreground">{component.value}</span>
                    </div>
                    <Progress
                      value={component.value}
                      size="sm"
                      tone={component.value >= 70 ? "success" : component.value >= 45 ? "warning" : "danger"}
                      label={`${component.name} score`}
                    />
                    <p className="mt-1 text-2xs text-subtle-foreground">{component.detail}</p>
                  </div>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Change impact</CardTitle>
          <CardDescription>{impact.summary || "No change set was analysed for this run."}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {impact.risk_band ? (
              <Badge tone={riskTone(impact.risk_band)} size="sm">
                {humanizeToken(impact.risk_band)} risk
                {impact.risk_score != null ? ` · ${impact.risk_score}` : ""}
              </Badge>
            ) : null}
            {impact.counts?.changed != null ? (
              <Badge tone="neutral" size="sm">{impact.counts.changed} changed</Badge>
            ) : null}
            {impact.counts?.impacted != null ? (
              <Badge tone="neutral" size="sm">{impact.counts.impacted} impacted</Badge>
            ) : null}
          </div>
          {concerns.length > 0 ? (
            <div>
              <p className="mb-1.5 text-2xs font-semibold uppercase tracking-wide text-subtle-foreground">
                Concerns flagged
              </p>
              <ul className="space-y-1.5">
                {concerns.slice(0, 6).map(([name, evidence]) => (
                  <li key={name} className="text-xs">
                    <span className="font-medium">{humanizeToken(name)}</span>
                    {evidence?.length ? (
                      <span className="text-subtle-foreground"> — {evidence[0]}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">No product concerns were flagged for this change.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Test selection</CardTitle>
          <CardDescription>{selection.rationale || "No test selection was computed for this run."}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {selection.strategy ? <Badge tone="info" size="sm">{humanizeToken(selection.strategy)}</Badge> : null}
            {selection.counts?.selected != null ? (
              <Badge tone="neutral" size="sm">
                {selection.counts.selected}/{selection.counts.available ?? 0} selected
              </Badge>
            ) : null}
            {selection.estimated_seconds_saved ? (
              <Badge tone="success" size="sm">~{Math.round(selection.estimated_seconds_saved)}s saved</Badge>
            ) : null}
          </div>
          {selected.length > 0 ? (
            <ul className="space-y-1">
              {selected.slice(0, 5).map((item) => (
                <li key={item.path} className="flex items-center justify-between gap-2">
                  <code className="min-w-0 flex-1 truncate font-mono text-2xs">{item.path}</code>
                  <Badge tone={confidenceTone(item.confidence)} size="sm">{item.confidence}</Badge>
                </li>
              ))}
            </ul>
          ) : null}
          {gaps.length > 0 ? (
            <div>
              <p className="mb-1.5 flex items-center gap-1 text-2xs font-semibold uppercase tracking-wide text-warning">
                <TriangleAlert className="size-3" aria-hidden />
                Coverage gaps
              </p>
              <ul className="space-y-1">
                {gaps.slice(0, 6).map((gap) => (
                  <li key={gap.path} className="flex items-center justify-between gap-2">
                    <code className="min-w-0 flex-1 truncate font-mono text-2xs">{gap.path}</code>
                    <span className="shrink-0 text-2xs text-subtle-foreground">
                      {humanizeToken(gap.kind)} · risk {gap.risk}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Every impacted module has a test referencing it.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function LogPanel({ projectId, planId, live }: { projectId: string; planId: string; live: boolean }) {
  const [level, setLevel] = React.useState("all");
  const [follow, setFollow] = React.useState(true);
  const bottomRef = React.useRef<HTMLDivElement>(null);

  const logs = useQuery<Page<ExecutionLogEntry>>(
    `${keys.executionPlanLogs(projectId, planId)}?${level}`,
    () => listExecutionPlanLogs(projectId, planId, { level, limit: 500 }),
    { enabled: true, refetchInterval: live ? LIVE_POLL_MS : undefined }
  );

  const items = logs.data?.items ?? [];

  // Keep the newest line in view while following a live run.
  React.useEffect(() => {
    if (follow && live) bottomRef.current?.scrollIntoView({ block: "nearest" });
  }, [items.length, follow, live]);

  return (
    <Card className="overflow-hidden">
      <CardHeader
        action={
          <div className="flex items-center gap-3">
            {live ? <Checkbox checked={follow} onChange={(e) => setFollow(e.target.checked)} label="Follow" /> : null}
            <Select
              value={level}
              onChange={(event) => setLevel(event.target.value)}
              aria-label="Filter by level"
              className="h-8 w-auto min-w-28 text-xs"
            >
              <option value="all">All levels</option>
              <option value="info">Info</option>
              <option value="warning">Warning</option>
              <option value="error">Error</option>
            </Select>
          </div>
        }
      >
        <CardTitle>Logs</CardTitle>
        <CardDescription>
          {formatNumber(logs.data?.total ?? 0)} lines, oldest first
          {(logs.data?.total ?? 0) > items.length ? ` · showing the first ${items.length}` : ""}
        </CardDescription>
      </CardHeader>

      {logs.isLoading ? (
        <div className="p-4">
          <SkeletonList rows={4} />
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          bordered={false}
          compact
          kind="empty"
          icon={ScrollText}
          title="No log lines"
          description="This run has not written any logs at this level."
        />
      ) : (
        <div className="max-h-[32rem] overflow-y-auto bg-surface-2 p-3 font-mono text-2xs leading-5">
          {items.map((entry) => (
            <div key={entry.id} className="flex gap-3 px-1 py-0.5 hover:bg-surface-3">
              <span className="shrink-0 text-subtle-foreground" title={formatDateTime(entry.created_at)}>
                {new Date(entry.created_at).toLocaleTimeString()}
              </span>
              <span
                className={cn(
                  "w-14 shrink-0 uppercase",
                  entry.level === "error"
                    ? "text-danger"
                    : entry.level === "warning"
                      ? "text-warning"
                      : "text-subtle-foreground"
                )}
              >
                {entry.level}
              </span>
              <span className={cn("min-w-0 break-words", entry.level === "error" && "text-danger")}>
                {entry.message}
              </span>
            </div>
          ))}
          <div ref={bottomRef} />
        </div>
      )}
    </Card>
  );
}

function SandboxPanel({ plan }: { plan: ExecutionPlanDetail }) {
  if (plan.sandbox_sessions.length === 0) {
    return (
      <EmptyState
        kind="empty"
        icon={Box}
        title="No environment recorded"
        description="This run did not reach the stage that provisions an isolated environment."
      />
    );
  }

  return (
    <div className="space-y-3">
      {plan.sandbox_sessions.map((session) => {
        const leaked = Boolean(session.finished_at) && !session.cleaned_up_at;
        return (
          <Card key={session.id} className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold">{humanizeToken(session.runtime)}</h3>
                  <StatusChip status={session.status} size="sm" />
                  {session.runtime === "docker" ? (
                    <Badge tone="success" size="sm">
                      <ShieldCheck className="size-3" />
                      Isolated
                    </Badge>
                  ) : session.runtime === "unavailable" ? (
                    <Badge tone="danger" size="sm">
                      Refused
                    </Badge>
                  ) : (
                    <Badge tone="warning" size="sm">
                      No isolation
                    </Badge>
                  )}
                  {leaked ? (
                    <Badge tone="danger" size="sm">
                      Not cleaned up
                    </Badge>
                  ) : null}
                </div>
                {session.image ? (
                  <code className="mt-1 block break-all font-mono text-2xs text-muted-foreground">
                    {session.image}
                  </code>
                ) : null}
              </div>
              <p className="shrink-0 text-2xs text-subtle-foreground">
                {session.started_at ? formatRelativeTime(session.started_at) : "—"}
              </p>
            </div>

            {session.error_message ? (
              <p className="mt-3 rounded-md border border-danger/25 bg-danger/[0.07] px-3 py-2 font-mono text-2xs leading-5 text-danger">
                {session.error_message}
              </p>
            ) : null}

            <dl className="mt-3 grid gap-2 sm:grid-cols-3">
              <Detail label="Container" value={session.external_id ?? "—"} mono />
              <Detail label="Started" value={session.started_at ? formatDateTime(session.started_at) : "—"} />
              <Detail
                label="Torn down"
                value={session.cleaned_up_at ? formatDateTime(session.cleaned_up_at) : "Never"}
                tone={leaked ? "text-danger" : undefined}
              />
            </dl>
          </Card>
        );
      })}
    </div>
  );
}

function Detail({ label, value, mono, tone }: { label: string; value: string; mono?: boolean; tone?: string }) {
  return (
    <div className="rounded-md border border-border bg-surface-2 px-2.5 py-1.5">
      <dt className="text-2xs text-subtle-foreground">{label}</dt>
      <dd className={cn("truncate text-2xs", mono && "font-mono", tone)}>{value}</dd>
    </div>
  );
}

function ArtifactPanel({ projectId, planId }: { projectId: string; planId: string }) {
  const artifacts = useQuery<ExecutionArtifact[]>(
    keys.executionPlanArtifacts(projectId, planId),
    () => listExecutionPlanArtifacts(projectId, planId),
    { enabled: true }
  );

  if (artifacts.isLoading) return <SkeletonList rows={3} />;

  const items = artifacts.data ?? [];
  if (items.length === 0) {
    return (
      <EmptyState
        kind="empty"
        icon={FileArchive}
        title="No artifacts collected"
        description="Screenshots, videos, traces and coverage files appear here once a run collects them. Nothing was recorded for this run."
      />
    );
  }

  return (
    <Card className="overflow-hidden">
      <ul className="divide-y divide-border">
        {items.map((artifact) => (
          <li key={artifact.id} className="flex items-center gap-3 p-3.5">
            <FileArchive className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium">{artifact.name || artifact.kind}</p>
              <p className="text-2xs text-subtle-foreground">
                {humanizeToken(artifact.kind)}
                {artifact.size_bytes ? ` · ${formatBytes(artifact.size_bytes)}` : ""}
              </p>
            </div>
            <a
              href={artifact.storage_url}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 text-xs text-primary transition hover:underline"
            >
              Open
            </a>
          </li>
        ))}
      </ul>
    </Card>
  );
}
