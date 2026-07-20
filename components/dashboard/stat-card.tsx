"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { ArrowRight, TrendingDown, TrendingUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Sparkline } from "@/components/charts/sparkline";
import { Tooltip } from "@/components/ui/tooltip";

type Tone = "neutral" | "primary" | "success" | "warning" | "danger" | "info";

const iconTone: Record<Tone, string> = {
  neutral: "bg-surface-3 text-muted-foreground",
  primary: "bg-primary/10 text-primary",
  success: "bg-success/10 text-success",
  warning: "bg-warning/10 text-warning",
  danger: "bg-danger/10 text-danger",
  info: "bg-info/10 text-info"
};

export type MetricCardProps = {
  label: string;
  /** Pre-formatted so the caller controls units and precision. */
  value: string;
  icon?: React.ElementType;
  tone?: Tone;
  /** Secondary line: a count, a breakdown, or the source of the number. */
  detail?: React.ReactNode;
  /**
   * Period-over-period change. Only pass this when a real comparison exists —
   * omit it rather than showing a zero delta for a single data point.
   */
  delta?: { value: number; label: string; inverted?: boolean } | null;
  sparkline?: number[];
  href?: string;
  /** Explains how a derived number was computed. */
  hint?: string;
  className?: string;
};

export function MetricCard({
  label,
  value,
  icon: Icon,
  tone = "neutral",
  detail,
  delta,
  sparkline,
  href,
  hint,
  className
}: MetricCardProps) {
  // `inverted` covers metrics where down is good (failures, open bugs).
  const positive = delta ? (delta.inverted ? delta.value < 0 : delta.value > 0) : false;
  const flat = delta ? Math.abs(delta.value) < 0.05 : true;

  const content = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <p className="text-xs font-medium text-muted-foreground">{label}</p>
          {hint ? (
            <Tooltip content={hint}>
              <span
                className="grid size-3.5 cursor-help place-items-center rounded-full border border-border text-[0.5rem] font-semibold text-subtle-foreground"
                aria-label={hint}
              >
                ?
              </span>
            </Tooltip>
          ) : null}
        </div>
        {Icon ? (
          <span className={cn("grid size-7 shrink-0 place-items-center rounded-md", iconTone[tone])}>
            <Icon className="size-3.5" aria-hidden />
          </span>
        ) : null}
      </div>

      <div className="mt-3 flex items-end justify-between gap-3">
        <p className="text-2xl font-semibold tracking-tight tabular">{value}</p>
        {sparkline && sparkline.length > 1 ? (
          <Sparkline
            values={sparkline}
            tone={tone === "danger" ? "danger" : tone === "warning" ? "warning" : "primary"}
            className="mb-1 shrink-0"
          />
        ) : null}
      </div>

      <div className="mt-2 flex items-center gap-2">
        {delta && !flat ? (
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-2xs font-medium tabular",
              positive ? "bg-success/10 text-success" : "bg-danger/10 text-danger"
            )}
          >
            {delta.value > 0 ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}
            {delta.value > 0 ? "+" : ""}
            {delta.value.toFixed(1)}
            {delta.label}
          </span>
        ) : null}
        {detail ? <p className="min-w-0 truncate text-2xs text-subtle-foreground">{detail}</p> : null}
      </div>
    </>
  );

  if (href) {
    return (
      <Card interactive className={cn("group relative p-4", className)}>
        <Link href={href as Route} className="absolute inset-0 z-10" aria-label={label} />
        {content}
        <ArrowRight className="absolute right-3.5 bottom-3.5 size-3.5 text-subtle-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
      </Card>
    );
  }

  return <Card className={cn("p-4", className)}>{content}</Card>;
}

/** Backwards-compatible alias for the original dashboard stat card. */
export function StatCard({
  label,
  value,
  detail,
  tone
}: {
  label: string;
  value: string;
  detail: string;
  tone: "green" | "cyan" | "amber";
}) {
  const mapped: Tone = tone === "green" ? "success" : tone === "amber" ? "warning" : "info";
  return <MetricCard label={label} value={value} detail={detail} tone={mapped} />;
}
