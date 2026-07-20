import * as React from "react";
import { cn } from "@/lib/utils";

type Tone = "primary" | "success" | "warning" | "danger" | "info" | "neutral";

const toneClass: Record<Tone, string> = {
  primary: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  info: "bg-info",
  neutral: "bg-muted-foreground"
};

export function Progress({
  value,
  tone = "primary",
  size = "md",
  className,
  indicatorClassName,
  label
}: {
  /** 0–100. Pass `null` for an indeterminate bar. */
  value: number | null;
  tone?: Tone;
  size?: "xs" | "sm" | "md";
  className?: string;
  indicatorClassName?: string;
  label?: string;
}) {
  const height = size === "xs" ? "h-1" : size === "sm" ? "h-1.5" : "h-2";
  const indeterminate = value === null;
  const clamped = indeterminate ? 0 : Math.max(0, Math.min(100, value));

  return (
    <div
      role="progressbar"
      aria-valuenow={indeterminate ? undefined : Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
      className={cn("relative w-full overflow-hidden rounded-full bg-surface-3", height, className)}
    >
      {indeterminate ? (
        <div
          className={cn(
            "absolute inset-y-0 left-0 w-full rounded-full animate-progress-sweep",
            toneClass[tone],
            indicatorClassName
          )}
        />
      ) : (
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-500 ease-out-expo",
            toneClass[tone],
            indicatorClassName
          )}
          style={{ width: `${clamped}%` }}
        />
      )}
    </div>
  );
}

/**
 * Segmented pass/fail/skip bar. Communicates composition in one row, which a
 * single-value bar cannot do.
 */
export function StackedProgress({
  segments,
  size = "md",
  className
}: {
  segments: { value: number; tone: Tone; label: string }[];
  size?: "xs" | "sm" | "md";
  className?: string;
}) {
  const height = size === "xs" ? "h-1" : size === "sm" ? "h-1.5" : "h-2";
  const total = segments.reduce((sum, segment) => sum + segment.value, 0);

  if (total <= 0) {
    return <div className={cn("w-full rounded-full bg-surface-3", height, className)} />;
  }

  return (
    <div className={cn("flex w-full overflow-hidden rounded-full bg-surface-3", height, className)}>
      {segments
        .filter((segment) => segment.value > 0)
        .map((segment) => (
          <div
            key={segment.label}
            className={cn("h-full transition-[width] duration-500 ease-out-expo", toneClass[segment.tone])}
            style={{ width: `${(segment.value / total) * 100}%` }}
            title={`${segment.label}: ${segment.value}`}
          />
        ))}
    </div>
  );
}

/** Circular progress for compact score displays (risk, coverage, health). */
export function ProgressRing({
  value,
  size = 56,
  strokeWidth = 5,
  tone = "primary",
  children,
  className
}: {
  value: number;
  size?: number;
  strokeWidth?: number;
  tone?: Tone;
  children?: React.ReactNode;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  const stroke: Record<Tone, string> = {
    primary: "stroke-primary",
    success: "stroke-success",
    warning: "stroke-warning",
    danger: "stroke-danger",
    info: "stroke-info",
    neutral: "stroke-muted-foreground"
  };

  return (
    <div className={cn("relative inline-grid place-items-center", className)} style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={strokeWidth}
          fill="none"
          className="stroke-surface-3"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={strokeWidth}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className={cn(stroke[tone], "transition-[stroke-dashoffset] duration-700 ease-out-expo")}
        />
      </svg>
      {children ? <div className="absolute inset-0 grid place-items-center">{children}</div> : null}
    </div>
  );
}
