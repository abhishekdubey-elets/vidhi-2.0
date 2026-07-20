"use client";

import * as React from "react";
import { Download, FileBarChart, Plus, ShieldAlert, TrendingUp } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { invalidate, useMutation, useQuery } from "@/hooks/use-query";
import { createReleaseReport, keys, listReleaseReports } from "@/lib/api/endpoints";
import { errorMessage } from "@/lib/api/client";
import type { ReleaseReport } from "@/lib/api/types";
import { MetricCard } from "@/components/dashboard/stat-card";
import { DataState, isBlocked } from "@/components/data-state";
import { PageHeading } from "@/components/page-heading";
import { EmptyState, ErrorBanner } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DrawerContent
} from "@/components/ui/dialog";
import { Field, Input, SearchInput, Textarea } from "@/components/ui/input";
import { Progress, ProgressRing } from "@/components/ui/progress";
import { SkeletonList } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { formatDateTime, formatNumber, formatRelativeTime, humanizeToken } from "@/lib/format";

function riskTone(score: number | null) {
  if (score === null) return "neutral" as const;
  if (score >= 70) return "danger" as const;
  if (score >= 40) return "warning" as const;
  return "success" as const;
}

function riskLabel(score: number | null) {
  if (score === null) return "Not scored";
  if (score >= 70) return "High risk";
  if (score >= 40) return "Moderate risk";
  return "Low risk";
}

/**
 * Release reports.
 *
 * Reports are stored records with a free-form `metrics` object. Whatever keys a
 * reporting workflow writes are rendered as-is — nothing is assumed about the
 * shape, and no metric is synthesised when one is absent.
 */
export default function ReportsPage() {
  const { authenticated, projectId, project, isLoading: workspaceLoading, canWrite } = useWorkspace();

  const [query, setQuery] = React.useState("");
  const [createOpen, setCreateOpen] = React.useState(false);
  const [selected, setSelected] = React.useState<ReleaseReport | null>(null);

  const reports = useQuery<ReleaseReport[]>(
    projectId ? keys.releaseReports(projectId) : null,
    () => listReleaseReports(projectId!),
    { enabled: Boolean(projectId) }
  );

  const rows = React.useMemo(() => reports.data ?? [], [reports.data]);

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter(
      (report) =>
        report.release.toLowerCase().includes(needle) ||
        report.summary?.toLowerCase().includes(needle)
    );
  }, [rows, query]);

  const scored = React.useMemo(
    () => rows.filter((report) => report.risk_score !== null),
    [rows]
  );

  const averageRisk = React.useMemo(() => {
    if (scored.length === 0) return null;
    return scored.reduce((sum, report) => sum + (report.risk_score ?? 0), 0) / scored.length;
  }, [scored]);

  const highRisk = scored.filter((report) => (report.risk_score ?? 0) >= 70).length;

  /** Exports the fetched reports as JSON — done client-side, no export endpoint exists. */
  const exportJson = React.useCallback(() => {
    const blob = new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${project?.name ?? "project"}-release-reports.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }, [rows, project]);

  const blockedProps = {
    authenticated,
    projectId: workspaceLoading ? undefined : projectId,
    error: reports.error,
    onRetry: reports.refetch,
    entity: "release reports"
  };
  const blocked = isBlocked(blockedProps);

  if (blocked && !workspaceLoading) {
    return (
      <>
        <PageHeading eyebrow="Quality" title="Release Reports" description="Release readiness records." />
        <DataState {...blockedProps} />
      </>
    );
  }

  return (
    <>
      <PageHeading
        eyebrow="Quality"
        title="Release Reports"
        description="Release readiness records with risk scores, summaries and whatever metrics the reporting workflow stored."
        meta={
          rows.length > 0 ? (
            <span className="text-2xs text-subtle-foreground">
              {formatNumber(rows.length)} {rows.length === 1 ? "report" : "reports"} · latest{" "}
              {formatRelativeTime(rows[0]?.created_at)}
            </span>
          ) : null
        }
        action={
          <>
            {rows.length > 0 ? (
              <Button variant="secondary" size="sm" onClick={exportJson}>
                <Download />
                Export JSON
              </Button>
            ) : null}
            {canWrite ? (
              <Button size="sm" onClick={() => setCreateOpen(true)}>
                <Plus />
                New report
              </Button>
            ) : null}
          </>
        }
      />

      {reports.isLoading || workspaceLoading ? (
        <SkeletonList rows={4} />
      ) : rows.length === 0 ? (
        <EmptyState
          kind="empty"
          icon={FileBarChart}
          title="No release reports yet"
          description="A release report captures the quality position of a specific release — its risk score, an executive summary and any metrics your reporting workflow records."
          action={
            canWrite ? (
              <Button onClick={() => setCreateOpen(true)}>
                <Plus />
                Create a report
              </Button>
            ) : (
              <span className="text-xs text-muted-foreground">
                Your role cannot publish release reports.
              </span>
            )
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <MetricCard
              label="Reports"
              value={formatNumber(rows.length)}
              icon={FileBarChart}
              tone="primary"
              detail={`${formatNumber(scored.length)} with a risk score`}
            />
            <MetricCard
              label="Average risk"
              value={averageRisk === null ? "—" : averageRisk.toFixed(0)}
              icon={TrendingUp}
              tone={averageRisk === null ? "neutral" : riskTone(Math.round(averageRisk))}
              detail={averageRisk === null ? "No scored reports" : riskLabel(Math.round(averageRisk))}
              hint="Mean of the risk_score field across reports that carry one."
            />
            <MetricCard
              label="High risk"
              value={formatNumber(highRisk)}
              icon={ShieldAlert}
              tone={highRisk > 0 ? "danger" : "success"}
              detail="Score of 70 or above"
            />
          </div>

          <div className="max-w-xs">
            <SearchInput
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onClear={() => setQuery("")}
              placeholder="Search releases…"
            />
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              kind="search"
              title="No reports match"
              description="Try a different release name."
            />
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {filtered.map((report) => (
                <Card
                  key={report.id}
                  interactive
                  className="p-4"
                  onClick={() => setSelected(report)}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-semibold">{report.release}</h3>
                      <p className="mt-0.5 text-2xs text-subtle-foreground">
                        {formatRelativeTime(report.created_at)}
                      </p>
                    </div>
                    {report.risk_score !== null ? (
                      <ProgressRing
                        value={report.risk_score}
                        size={48}
                        strokeWidth={4}
                        tone={riskTone(report.risk_score)}
                      >
                        <span className="text-xs font-semibold tabular">{report.risk_score}</span>
                      </ProgressRing>
                    ) : (
                      <Badge tone="neutral" size="sm">
                        Not scored
                      </Badge>
                    )}
                  </div>

                  {report.summary ? (
                    <p className="mt-3 line-clamp-3 text-xs leading-5 text-muted-foreground">
                      {report.summary}
                    </p>
                  ) : (
                    <p className="mt-3 text-xs italic text-subtle-foreground">
                      No executive summary was stored.
                    </p>
                  )}

                  <MetricChips metrics={report.metrics} limit={4} className="mt-3" />
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      <ReportDrawer report={selected} onClose={() => setSelected(null)} />
      <CreateReportDialog open={createOpen} onOpenChange={setCreateOpen} projectId={projectId} />
    </>
  );
}

/** Renders only primitive metric values — nested objects are not guessed at. */
function MetricChips({
  metrics,
  limit,
  className
}: {
  metrics: Record<string, unknown>;
  limit?: number;
  className?: string;
}) {
  const entries = Object.entries(metrics ?? {}).filter(([, value]) =>
    ["string", "number", "boolean"].includes(typeof value)
  );

  if (entries.length === 0) return null;
  const shown = limit ? entries.slice(0, limit) : entries;

  return (
    <div className={cn("flex flex-wrap gap-1.5", className)}>
      {shown.map(([key, value]) => (
        <span
          key={key}
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface-2 px-2 py-1 text-2xs"
        >
          <span className="text-subtle-foreground">{humanizeToken(key)}</span>
          <span className="font-medium tabular">{String(value)}</span>
        </span>
      ))}
      {limit && entries.length > limit ? (
        <span className="inline-flex items-center px-1 text-2xs text-subtle-foreground">
          +{entries.length - limit} more
        </span>
      ) : null}
    </div>
  );
}

function ReportDrawer({ report, onClose }: { report: ReleaseReport | null; onClose: () => void }) {
  const complexEntries = React.useMemo(() => {
    if (!report) return [];
    return Object.entries(report.metrics ?? {}).filter(
      ([, value]) => !["string", "number", "boolean"].includes(typeof value)
    );
  }, [report]);

  return (
    <Dialog open={Boolean(report)} onOpenChange={(open) => !open && onClose()}>
      {report ? (
        <DrawerContent aria-label="Release report detail">
          <div className="border-b border-border px-5 py-4 pr-12">
            <h2 className="text-sm font-semibold">{report.release}</h2>
            <p className="mt-0.5 text-2xs text-subtle-foreground">
              Created {formatDateTime(report.created_at)}
            </p>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto p-5">
            <section className="flex items-center gap-4 rounded-lg border border-border bg-surface-2 p-4">
              {report.risk_score !== null ? (
                <>
                  <ProgressRing
                    value={report.risk_score}
                    size={72}
                    strokeWidth={6}
                    tone={riskTone(report.risk_score)}
                  >
                    <span className="text-lg font-semibold tabular">{report.risk_score}</span>
                  </ProgressRing>
                  <div>
                    <p className="text-sm font-medium">{riskLabel(report.risk_score)}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Risk score of {report.risk_score} out of 100, as recorded on this report.
                    </p>
                    <Progress
                      className="mt-2 w-40"
                      value={report.risk_score}
                      size="sm"
                      tone={riskTone(report.risk_score)}
                    />
                  </div>
                </>
              ) : (
                <div>
                  <p className="text-sm font-medium">Risk not scored</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    This report was stored without a risk score.
                  </p>
                </div>
              )}
            </section>

            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-subtle-foreground">
                Executive summary
              </h3>
              {report.summary ? (
                <p className="whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
                  {report.summary}
                </p>
              ) : (
                <p className="rounded-lg border border-dashed border-border bg-surface-2 px-4 py-5 text-center text-xs text-muted-foreground">
                  No summary was stored for this release.
                </p>
              )}
            </section>

            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-subtle-foreground">
                Metrics
              </h3>
              {Object.keys(report.metrics ?? {}).length === 0 ? (
                <p className="rounded-lg border border-dashed border-border bg-surface-2 px-4 py-5 text-center text-xs text-muted-foreground">
                  No structured metrics were stored.
                </p>
              ) : (
                <>
                  <MetricChips metrics={report.metrics} />
                  {complexEntries.length > 0 ? (
                    <div className="mt-3">
                      <p className="mb-1.5 text-2xs text-subtle-foreground">
                        Nested values, shown raw:
                      </p>
                      <pre className="max-h-72 overflow-auto rounded-lg border border-border bg-surface-2 p-3 font-mono text-2xs leading-5">
                        <code>{JSON.stringify(Object.fromEntries(complexEntries), null, 2)}</code>
                      </pre>
                    </div>
                  ) : null}
                </>
              )}
            </section>

            {/*
              Approval workflow and shareable links would need routes that do not
              exist — reports have no status field and no share endpoint.
            */}
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-subtle-foreground">
                Distribution
              </h3>
              <div className="rounded-lg border border-dashed border-border bg-surface-2 p-4">
                <p className="text-xs leading-5 text-muted-foreground">
                  Approvals and shareable links are not available — release reports have no status field
                  and the API exposes no share or export route. Use the JSON export on the list view to
                  move a report elsewhere.
                </p>
              </div>
            </section>
          </div>
        </DrawerContent>
      ) : null}
    </Dialog>
  );
}

function CreateReportDialog({
  open,
  onOpenChange,
  projectId
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string | null;
}) {
  const toast = useToast();
  const [release, setRelease] = React.useState("");
  const [summary, setSummary] = React.useState("");
  const [riskScore, setRiskScore] = React.useState("");
  const [metricsText, setMetricsText] = React.useState("");
  const [metricsError, setMetricsError] = React.useState<string | null>(null);

  const create = useMutation(createReleaseReport);

  React.useEffect(() => {
    if (open) {
      setRelease("");
      setSummary("");
      setRiskScore("");
      setMetricsText("");
      setMetricsError(null);
    }
  }, [open]);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!projectId) return;
    setMetricsError(null);

    let metrics: Record<string, unknown> = {};
    if (metricsText.trim()) {
      try {
        const parsed = JSON.parse(metricsText) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          setMetricsError("Metrics must be a JSON object.");
          return;
        }
        metrics = parsed as Record<string, unknown>;
      } catch {
        setMetricsError("Metrics must be valid JSON.");
        return;
      }
    }

    const parsedScore = riskScore.trim() === "" ? null : Number(riskScore);
    if (parsedScore !== null && (Number.isNaN(parsedScore) || parsedScore < 0 || parsedScore > 100)) {
      setMetricsError("Risk score must be a number between 0 and 100.");
      return;
    }

    const result = await create.mutate(projectId, {
      release: release.trim(),
      summary: summary.trim() || null,
      risk_score: parsedScore,
      metrics
    });
    if (!result) return;

    invalidate(keys.releaseReports(projectId));
    onOpenChange(false);
    toast.success(`${result.release} published`);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <form onSubmit={onSubmit}>
          <DialogHeader>
            <DialogTitle>New release report</DialogTitle>
            <DialogDescription>
              Records the quality position of a release. Reports are immutable once created.
            </DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-4">
            <Field label="Release" htmlFor="report-release" required>
              <Input
                id="report-release"
                value={release}
                onChange={(event) => setRelease(event.target.value)}
                placeholder="v2.4.0"
                maxLength={255}
                autoFocus
                required
              />
            </Field>

            <Field label="Executive summary" htmlFor="report-summary">
              <Textarea
                id="report-summary"
                value={summary}
                onChange={(event) => setSummary(event.target.value)}
                placeholder="What shipped, what regressed, and what is still open."
                className="min-h-28"
              />
            </Field>

            <Field
              label="Risk score"
              htmlFor="report-risk"
              hint="0–100. Leave blank if the release was not scored."
            >
              <Input
                id="report-risk"
                type="number"
                min={0}
                max={100}
                value={riskScore}
                onChange={(event) => setRiskScore(event.target.value)}
                placeholder="35"
                className="max-w-32"
              />
            </Field>

            <Field
              label="Metrics"
              htmlFor="report-metrics"
              hint='Optional JSON object, e.g. {"pass_rate": 97.2, "open_defects": 3}'
              error={metricsError}
            >
              <Textarea
                id="report-metrics"
                value={metricsText}
                onChange={(event) => setMetricsText(event.target.value)}
                placeholder='{\n  "pass_rate": 97.2,\n  "open_defects": 3\n}'
                className="min-h-28 font-mono text-xs"
                spellCheck={false}
                aria-invalid={Boolean(metricsError)}
              />
            </Field>

            {create.error ? (
              <ErrorBanner title="Could not publish report" description={errorMessage(create.error)} />
            ) : null}
          </DialogBody>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={create.isPending} disabled={!release.trim()}>
              <Plus />
              Publish report
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
