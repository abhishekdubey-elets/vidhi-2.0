"use client";

import * as React from "react";
import { Eye, ImageOff, LayoutGrid, Rows3, TriangleAlert } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { useQuery } from "@/hooks/use-query";
import { keys, listScreenshots } from "@/lib/api/endpoints";
import type { Screenshot } from "@/lib/api/types";
import { MetricCard } from "@/components/dashboard/stat-card";
import { DataState, isBlocked } from "@/components/data-state";
import { PageHeading, RefreshControl } from "@/components/page-heading";
import { EmptyState } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { SearchInput } from "@/components/ui/input";
import { Segmented } from "@/components/ui/tabs";
import { SkeletonList } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { formatDateTime, formatNumber, formatRelativeTime } from "@/lib/format";

function diffTone(score: number | null) {
  if (score === null) return "neutral" as const;
  if (score >= 10) return "danger" as const;
  if (score > 0) return "warning" as const;
  return "success" as const;
}

/**
 * Visual regression.
 *
 * Screenshots are written by an execution worker; the API exposes only a
 * project-wide list with no per-execution filter and no baseline/comparison
 * pairing, so this screen presents captures and their recorded diff scores
 * without implying a baseline comparison it cannot perform.
 */
export default function VisualRegressionPage() {
  const { authenticated, projectId, isLoading: workspaceLoading } = useWorkspace();

  const [query, setQuery] = React.useState("");
  const [layout, setLayout] = React.useState<"grid" | "list">("grid");
  const [preview, setPreview] = React.useState<Screenshot | null>(null);

  const screenshots = useQuery<Screenshot[]>(
    projectId ? keys.screenshots(projectId) : null,
    () => listScreenshots(projectId!),
    { enabled: Boolean(projectId) }
  );

  const rows = React.useMemo(() => screenshots.data ?? [], [screenshots.data]);

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter(
      (shot) =>
        shot.execution_id.toLowerCase().includes(needle) ||
        shot.storage_url.toLowerCase().includes(needle)
    );
  }, [rows, query]);

  const withDiff = rows.filter((shot) => (shot.diff_score ?? 0) > 0);
  const worst = rows.reduce<number | null>(
    (max, shot) => (shot.diff_score === null ? max : Math.max(max ?? 0, shot.diff_score)),
    null
  );

  const blockedProps = {
    authenticated,
    projectId: workspaceLoading ? undefined : projectId,
    error: screenshots.error,
    onRetry: screenshots.refetch,
    entity: "screenshots"
  };
  const blocked = isBlocked(blockedProps);

  if (blocked && !workspaceLoading) {
    return (
      <>
        <PageHeading eyebrow="Quality" title="Visual Regression" description="Captured screenshots and diff scores." />
        <DataState {...blockedProps} />
      </>
    );
  }

  return (
    <>
      <PageHeading
        eyebrow="Quality"
        title="Visual Regression"
        description="Screenshots captured during execution, with the diff score recorded against each capture."
        meta={
          rows.length > 0 ? (
            <span className="text-2xs text-subtle-foreground">
              {formatNumber(rows.length)} {rows.length === 1 ? "capture" : "captures"}
            </span>
          ) : null
        }
        action={
          <RefreshControl
            updatedAt={screenshots.updatedAt}
            isValidating={screenshots.isValidating}
            onRefresh={screenshots.refetch}
          />
        }
      />

      {screenshots.isLoading || workspaceLoading ? (
        <SkeletonList rows={3} />
      ) : rows.length === 0 ? (
        <EmptyState
          kind="empty"
          icon={Eye}
          title="No screenshots captured"
          description="Visual artifacts appear here once an execution worker stores screenshots and diff scores. Nothing is rendered until real captures exist."
          hint={
            <span className="font-mono text-2xs">
              Waiting on a worker to write to the screenshots table
            </span>
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <MetricCard
              label="Captures"
              value={formatNumber(rows.length)}
              icon={Eye}
              tone="primary"
              detail={`Across ${formatNumber(new Set(rows.map((shot) => shot.execution_id)).size)} executions`}
            />
            <MetricCard
              label="With visual diff"
              value={formatNumber(withDiff.length)}
              icon={TriangleAlert}
              tone={withDiff.length > 0 ? "warning" : "success"}
              detail={
                rows.length > 0
                  ? `${((withDiff.length / rows.length) * 100).toFixed(0)}% of captures`
                  : undefined
              }
            />
            <MetricCard
              label="Largest diff"
              value={worst === null ? "—" : `${worst}%`}
              icon={LayoutGrid}
              tone={diffTone(worst)}
            />
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="sm:max-w-xs sm:flex-1">
              <SearchInput
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onClear={() => setQuery("")}
                placeholder="Search by execution or URL…"
              />
            </div>
            <Segmented
              className="sm:ml-auto"
              value={layout}
              onChange={setLayout}
              ariaLabel="Layout"
              options={[
                { value: "grid", label: "Grid", icon: LayoutGrid },
                { value: "list", label: "List", icon: Rows3 }
              ]}
            />
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              kind="search"
              title="No captures match"
              description="Try a different execution id or URL fragment."
            />
          ) : layout === "grid" ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {filtered.map((shot) => (
                <Card key={shot.id} interactive className="overflow-hidden" onClick={() => setPreview(shot)}>
                  <CardHeader
                    action={
                      <Badge tone={diffTone(shot.diff_score)} size="sm">
                        {shot.diff_score === null ? "No score" : `${shot.diff_score}% diff`}
                      </Badge>
                    }
                  >
                    <CardTitle className="font-mono text-xs">
                      {shot.execution_id.slice(0, 8)}
                    </CardTitle>
                    <CardDescription>{formatRelativeTime(shot.created_at)}</CardDescription>
                  </CardHeader>
                  <CardContent className="p-3">
                    <ScreenshotImage url={shot.storage_url} />
                    {shot.diff_score !== null ? (
                      <Progress
                        className="mt-3"
                        size="sm"
                        value={Math.min(100, shot.diff_score)}
                        tone={diffTone(shot.diff_score)}
                        label="Visual difference"
                      />
                    ) : null}
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : (
            <Card className="overflow-hidden">
              <ul className="divide-y divide-border">
                {filtered.map((shot) => (
                  <li key={shot.id}>
                    <button
                      type="button"
                      onClick={() => setPreview(shot)}
                      className="flex w-full items-center gap-3 p-3 text-left transition hover:bg-surface-2"
                    >
                      <div className="h-12 w-20 shrink-0 overflow-hidden rounded border border-border bg-surface-3">
                        <ScreenshotImage url={shot.storage_url} className="h-full" thumbnail />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-mono text-xs font-medium">{shot.execution_id.slice(0, 8)}</p>
                        <p className="truncate text-2xs text-subtle-foreground">{shot.storage_url}</p>
                      </div>
                      <span className="shrink-0 text-2xs text-subtle-foreground">
                        {formatRelativeTime(shot.created_at)}
                      </span>
                      <Badge tone={diffTone(shot.diff_score)} size="sm">
                        {shot.diff_score === null ? "No score" : `${shot.diff_score}%`}
                      </Badge>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <p className="text-2xs leading-4 text-subtle-foreground">
            Baseline-versus-current comparison is not available: screenshots are stored as individual
            captures with a diff score, and the API exposes no baseline pairing or per-execution filter.
          </p>
        </div>
      )}

      <Dialog open={Boolean(preview)} onOpenChange={(open) => !open && setPreview(null)}>
        {preview ? (
          <DialogContent size="xl" className="p-0">
            <div className="border-b border-border px-5 py-3.5 pr-12">
              <div className="flex items-center gap-2">
                <h2 className="font-mono text-sm font-semibold">{preview.execution_id.slice(0, 12)}</h2>
                <Badge tone={diffTone(preview.diff_score)} size="sm">
                  {preview.diff_score === null ? "No score" : `${preview.diff_score}% diff`}
                </Badge>
              </div>
              <p className="mt-0.5 text-2xs text-subtle-foreground">
                Captured {formatDateTime(preview.created_at)}
              </p>
            </div>
            <div className="bg-surface-2 p-4">
              <ScreenshotImage url={preview.storage_url} full />
            </div>
            <div className="border-t border-border px-5 py-3">
              <a
                href={preview.storage_url}
                target="_blank"
                rel="noopener noreferrer"
                className="break-all font-mono text-2xs text-muted-foreground transition hover:text-primary"
              >
                {preview.storage_url}
              </a>
            </div>
          </DialogContent>
        ) : null}
      </Dialog>
    </>
  );
}

/** Screenshots live on arbitrary storage hosts, so a load failure is expected and handled. */
function ScreenshotImage({
  url,
  className,
  thumbnail = false,
  full = false
}: {
  url: string;
  className?: string;
  thumbnail?: boolean;
  full?: boolean;
}) {
  const [failed, setFailed] = React.useState(false);

  if (failed) {
    return (
      <div
        className={cn(
          "grid place-items-center rounded border border-dashed border-border bg-surface-2 text-subtle-foreground",
          thumbnail ? "size-full" : full ? "min-h-64" : "aspect-video w-full",
          className
        )}
      >
        <div className="text-center">
          <ImageOff className={cn("mx-auto", thumbnail ? "size-3.5" : "size-5")} aria-hidden />
          {!thumbnail ? <p className="mt-1.5 text-2xs">Image could not be loaded</p> : null}
        </div>
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element -- screenshots are stored on arbitrary external hosts
    <img
      src={url}
      alt="Execution screenshot"
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn(
        "rounded border border-border bg-surface-3 object-contain",
        thumbnail ? "size-full object-cover" : full ? "max-h-[70vh] w-full" : "aspect-video w-full",
        className
      )}
    />
  );
}
