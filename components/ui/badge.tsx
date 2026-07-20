import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { humanizeToken } from "@/lib/format";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 whitespace-nowrap border font-medium [&_svg]:size-3 [&_svg]:shrink-0",
  {
    variants: {
      tone: {
        neutral: "border-border bg-surface-3 text-muted-foreground",
        primary: "border-primary/25 bg-primary/10 text-primary",
        success: "border-success/25 bg-success/10 text-success",
        warning: "border-warning/25 bg-warning/10 text-warning",
        danger: "border-danger/25 bg-danger/10 text-danger",
        info: "border-info/25 bg-info/10 text-info",
        accent: "border-accent/25 bg-accent/10 text-accent",
        outline: "border-border-strong bg-transparent text-foreground",

        /* Aliases kept so earlier screens keep rendering during migration. */
        green: "border-success/25 bg-success/10 text-success",
        cyan: "border-accent/25 bg-accent/10 text-accent",
        amber: "border-warning/25 bg-warning/10 text-warning",
        red: "border-danger/25 bg-danger/10 text-danger"
      },
      size: {
        sm: "rounded px-1.5 py-0.5 text-2xs",
        md: "rounded-md px-2 py-0.5 text-xs",
        pill: "rounded-full px-2.5 py-1 text-xs"
      }
    },
    defaultVariants: { tone: "neutral", size: "md" }
  }
);

export type BadgeProps = React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>;

export function Badge({ className, tone, size, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone, size }), className)} {...props} />;
}

export type Tone = NonNullable<VariantProps<typeof badgeVariants>["tone"]>;

/**
 * Maps a backend status string onto a tone.
 *
 * The API stores status as free-form text, so this normalises the vocabularies
 * actually produced by the backend (executions, scans, input sources, test
 * cases, bug reports, pull requests) and falls back to neutral for anything
 * unrecognised rather than guessing at a colour.
 */
export function statusTone(status: string | null | undefined): Tone {
  if (!status) return "neutral";
  const value = status.toLowerCase().trim();

  if (["passed", "success", "succeeded", "completed", "healthy", "active", "connected", "merged", "resolved", "closed"].includes(value)) {
    return "success";
  }
  if (["failed", "failure", "error", "errored", "broken", "critical", "open"].includes(value)) {
    return "danger";
  }
  if (["running", "in_progress", "in-progress", "executing", "scanning", "syncing"].includes(value)) {
    return "info";
  }
  if (["queued", "pending", "waiting", "scheduled", "draft", "todo"].includes(value)) {
    return "warning";
  }
  if (["completed_with_errors", "partial", "degraded", "flaky", "unstable", "warning"].includes(value)) {
    return "warning";
  }
  if (["skipped", "cancelled", "canceled", "disabled", "archived", "inactive"].includes(value)) {
    return "neutral";
  }
  return "neutral";
}

/** Severity/priority share one vocabulary: low → critical. */
export function severityTone(value: string | null | undefined): Tone {
  if (!value) return "neutral";
  switch (value.toLowerCase().trim()) {
    case "critical":
    case "blocker":
      return "danger";
    case "high":
    case "major":
      return "warning";
    case "medium":
    case "normal":
      return "info";
    case "low":
    case "minor":
    case "trivial":
      return "neutral";
    default:
      return "neutral";
  }
}

/** Small filled dot; pulses while the status represents in-flight work. */
export function StatusDot({
  status,
  className
}: {
  status: string | null | undefined;
  className?: string;
}) {
  const tone = statusTone(status);
  const live = ["running", "in_progress", "in-progress", "executing", "scanning", "syncing", "queued", "pending"].includes(
    (status ?? "").toLowerCase().trim()
  );

  const color =
    tone === "success"
      ? "bg-success"
      : tone === "danger"
        ? "bg-danger"
        : tone === "warning"
          ? "bg-warning"
          : tone === "info"
            ? "bg-info"
            : "bg-muted-foreground";

  return (
    <span className={cn("relative flex size-2 shrink-0", className)}>
      {live ? (
        <span className={cn("absolute inline-flex size-full rounded-full opacity-60 animate-pulse-ring", color)} />
      ) : null}
      <span className={cn("relative inline-flex size-2 rounded-full", color)} />
    </span>
  );
}

/** Status badge with a leading dot, label humanised from the raw token. */
export function StatusChip({
  status,
  label,
  size = "md",
  className
}: {
  status: string | null | undefined;
  label?: string;
  size?: VariantProps<typeof badgeVariants>["size"];
  className?: string;
}) {
  return (
    <Badge tone={statusTone(status)} size={size} className={className}>
      <StatusDot status={status} />
      {label ?? humanizeToken(status, "Unknown")}
    </Badge>
  );
}

export { badgeVariants };
