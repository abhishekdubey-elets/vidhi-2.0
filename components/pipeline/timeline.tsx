"use client";

import * as React from "react";
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  ChevronRight,
  CircleDashed,
  Loader2,
  ShieldOff,
  Terminal,
  XCircle
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { TimelineEntry } from "@/lib/api/types";
import { Badge } from "@/components/ui/badge";
import { formatDateTime, formatRelativeTime, humanizeToken } from "@/lib/format";

/**
 * Vertical run timeline.
 *
 * Renders the merged step/sandbox/log stream the API returns. The entries are
 * already ordered server-side, so this component preserves that order rather
 * than re-sorting — the backend has `sequence` to break timestamp ties, which
 * the client does not.
 */

function statusIcon(entry: TimelineEntry) {
  if (entry.kind === "log") return Terminal;
  if (entry.kind === "sandbox") return entry.status === "refused" ? ShieldOff : Box;
  switch (entry.status) {
    case "completed":
      return CheckCircle2;
    case "failed":
      return XCircle;
    case "running":
      return Loader2;
    case "cancelled":
      return AlertTriangle;
    default:
      return CircleDashed;
  }
}

function tone(entry: TimelineEntry) {
  if (entry.level === "error") return "text-danger bg-danger/10 border-danger/25";
  switch (entry.status) {
    case "completed":
      return "text-success bg-success/10 border-success/25";
    case "running":
      return "text-info bg-info/10 border-info/25";
    case "cancelled":
      return "text-warning bg-warning/10 border-warning/25";
    default:
      return "text-muted-foreground bg-surface-3 border-border";
  }
}

function formatDuration(ms: number | null) {
  if (ms === null || ms === undefined) return null;
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}

export function ExecutionTimelineView({
  entries,
  className
}: {
  entries: TimelineEntry[];
  className?: string;
}) {
  const [expanded, setExpanded] = React.useState<Set<number>>(new Set());

  const toggle = (index: number) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });

  if (entries.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-border bg-surface-2 px-4 py-8 text-center text-xs text-muted-foreground">
        This plan has not recorded any steps yet.
      </p>
    );
  }

  return (
    <ol className={cn("relative space-y-1", className)}>
      {/* The rail sits behind the markers and stops short of the last one. */}
      <span className="absolute left-[0.9375rem] top-3 bottom-6 w-px bg-border" aria-hidden />

      {entries.map((entry, index) => {
        const Icon = statusIcon(entry);
        const duration = formatDuration(entry.duration_ms);
        const detailKeys = Object.keys(entry.detail ?? {});
        const isOpen = expanded.has(index);
        const leaked = entry.detail?.leaked === true;

        return (
          <li key={`${entry.kind}-${entry.name}-${index}`} className="relative flex gap-3">
            <span
              className={cn(
                "relative z-10 mt-1 grid size-8 shrink-0 place-items-center rounded-full border",
                tone(entry)
              )}
            >
              <Icon className={cn("size-3.5", entry.status === "running" && "animate-spin")} aria-hidden />
            </span>

            <div className="min-w-0 flex-1 pb-3">
              {entry.kind === "log" ? (
                <div className="pt-1.5">
                  <p
                    className={cn(
                      "break-words font-mono text-2xs leading-5",
                      entry.level === "error" ? "text-danger" : "text-muted-foreground"
                    )}
                  >
                    {entry.message}
                  </p>
                  {entry.at ? (
                    <p className="mt-0.5 text-[0.625rem] text-subtle-foreground">
                      {formatRelativeTime(entry.at)}
                    </p>
                  ) : null}
                </div>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => detailKeys.length > 0 && toggle(index)}
                    aria-expanded={detailKeys.length > 0 ? isOpen : undefined}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition",
                      detailKeys.length > 0 ? "hover:bg-surface-2" : "cursor-default"
                    )}
                  >
                    {detailKeys.length > 0 ? (
                      <ChevronRight
                        className={cn(
                          "size-3 shrink-0 text-subtle-foreground transition-transform",
                          isOpen && "rotate-90"
                        )}
                        aria-hidden
                      />
                    ) : (
                      <span className="w-3 shrink-0" aria-hidden />
                    )}

                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-xs font-medium">{humanizeToken(entry.name)}</span>
                        {entry.status ? (
                          <Badge
                            tone={
                              entry.level === "error"
                                ? "danger"
                                : entry.status === "completed"
                                  ? "success"
                                  : entry.status === "running"
                                    ? "info"
                                    : "neutral"
                            }
                            size="sm"
                          >
                            {humanizeToken(entry.status)}
                          </Badge>
                        ) : null}
                        {/* A terminal sandbox that was never torn down. */}
                        {leaked ? (
                          <Badge tone="warning" size="sm">
                            <AlertTriangle className="size-3" />
                            Not cleaned up
                          </Badge>
                        ) : null}
                      </span>

                      <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-2xs text-subtle-foreground">
                        {entry.at ? <span title={formatDateTime(entry.at)}>{formatRelativeTime(entry.at)}</span> : null}
                        {duration ? <span className="tabular">· {duration}</span> : null}
                      </span>
                    </span>
                  </button>

                  {entry.message ? (
                    <p
                      className={cn(
                        "ml-7 mt-1 break-words rounded-md px-2 py-1.5 font-mono text-2xs leading-5",
                        entry.level === "error"
                          ? "bg-danger/[0.07] text-danger"
                          : "bg-surface-2 text-muted-foreground"
                      )}
                    >
                      {entry.message}
                    </p>
                  ) : null}

                  {isOpen && detailKeys.length > 0 ? (
                    <dl className="ml-7 mt-1.5 divide-y divide-border rounded-md border border-border bg-surface-2">
                      {detailKeys.map((key) => (
                        <div key={key} className="flex items-start justify-between gap-4 px-2.5 py-1.5">
                          <dt className="text-2xs text-subtle-foreground">{humanizeToken(key)}</dt>
                          <dd className="min-w-0 break-all text-right font-mono text-2xs">
                            {formatDetail(entry.detail[key])}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                </>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function formatDetail(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}
