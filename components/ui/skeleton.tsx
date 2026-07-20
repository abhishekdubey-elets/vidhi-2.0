import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Skeletons mirror the *shape* of the content they replace so the layout does
 * not jump when real data lands.
 */
export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("skeleton", className)} aria-hidden {...props} />;
}

/** Paragraph placeholder; the last line is short, as real text tends to be. */
export function SkeletonText({
  lines = 3,
  className
}: {
  lines?: number;
  className?: string;
}) {
  return (
    <div className={cn("space-y-2", className)} aria-hidden>
      {Array.from({ length: lines }).map((_, index) => (
        <Skeleton
          key={index}
          className={cn("h-3.5", index === lines - 1 ? "w-2/5" : index % 2 === 0 ? "w-full" : "w-4/5")}
        />
      ))}
    </div>
  );
}

export function SkeletonMetricCard() {
  return (
    <div className="rounded-lg border border-border bg-surface-1 p-4 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="size-7 rounded-md" />
      </div>
      <Skeleton className="mt-4 h-7 w-20" />
      <Skeleton className="mt-2.5 h-3 w-28" />
    </div>
  );
}

export function SkeletonMetricGrid({ count = 4 }: { count?: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {Array.from({ length: count }).map((_, index) => (
        <SkeletonMetricCard key={index} />
      ))}
    </div>
  );
}

export function SkeletonTable({
  rows = 6,
  columns = 5,
  className
}: {
  rows?: number;
  columns?: number;
  className?: string;
}) {
  return (
    <div className={cn("overflow-hidden rounded-lg border border-border bg-surface-1", className)} aria-hidden>
      <div className="flex items-center gap-4 border-b border-border bg-surface-2 px-4 py-3">
        {Array.from({ length: columns }).map((_, index) => (
          <Skeleton key={index} className={cn("h-3", index === 0 ? "w-40" : "w-20")} />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, rowIndex) => (
        <div
          key={rowIndex}
          className="flex items-center gap-4 border-b border-border px-4 py-3.5 last:border-b-0"
          // Staggering the shimmer keeps rows from pulsing in lockstep.
          style={{ animationDelay: `${rowIndex * 60}ms` }}
        >
          {Array.from({ length: columns }).map((_, columnIndex) => (
            <Skeleton
              key={columnIndex}
              className={cn("h-3.5", columnIndex === 0 ? "w-48" : columnIndex === columns - 1 ? "w-16" : "w-24")}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

export function SkeletonChart({ className, height = 260 }: { className?: string; height?: number }) {
  return (
    <div className={cn("flex items-end gap-2 px-1", className)} style={{ height }} aria-hidden>
      {/* Deterministic heights — random values would re-shuffle on every render. */}
      {[52, 74, 46, 88, 62, 96, 58, 80, 68, 92, 50, 78].map((value, index) => (
        <Skeleton key={index} className="flex-1 rounded-t-md" style={{ height: `${value}%` }} />
      ))}
    </div>
  );
}

export function SkeletonList({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("space-y-3", className)} aria-hidden>
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="flex items-center gap-3 rounded-md border border-border bg-surface-1 p-3.5">
          <Skeleton className="size-9 shrink-0 rounded-md" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-3.5 w-1/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
      ))}
    </div>
  );
}
