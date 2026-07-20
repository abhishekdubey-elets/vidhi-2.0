import * as React from "react";
import { RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { formatRelativeTime } from "@/lib/format";

/**
 * Standard page header. `eyebrow` stays optional so screens can opt out of the
 * label without a layout shift.
 */
export function PageHeading({
  eyebrow,
  title,
  description,
  action,
  meta,
  className
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
  /** Status chips, counts or timestamps rendered under the description. */
  meta?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mb-5 flex flex-col justify-between gap-4 lg:flex-row lg:items-start", className)}>
      <div className="min-w-0 max-w-3xl">
        {eyebrow ? (
          <p className="text-2xs font-semibold uppercase tracking-wider text-primary">{eyebrow}</p>
        ) : null}
        <h1 className={cn("text-xl font-semibold tracking-tight md:text-2xl", eyebrow && "mt-1")}>
          {title}
        </h1>
        {description ? (
          <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{description}</p>
        ) : null}
        {meta ? <div className="mt-3 flex flex-wrap items-center gap-2">{meta}</div> : null}
      </div>
      {action ? <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div> : null}
    </div>
  );
}

/**
 * "Updated 2 minutes ago" plus a refresh control. Shows a live spinner while
 * revalidating so a background refetch is visible rather than silent.
 */
export function RefreshControl({
  updatedAt,
  isValidating,
  onRefresh,
  className
}: {
  updatedAt: number | null;
  isValidating?: boolean;
  onRefresh: () => void;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      {updatedAt ? (
        <span className="hidden text-2xs text-subtle-foreground sm:inline">
          Updated {formatRelativeTime(new Date(updatedAt))}
        </span>
      ) : null}
      <Button
        variant="secondary"
        size="sm"
        onClick={onRefresh}
        disabled={isValidating}
        aria-label="Refresh data"
      >
        <RefreshCw className={cn(isValidating && "animate-spin")} />
        Refresh
      </Button>
    </div>
  );
}
