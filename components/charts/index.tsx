"use client";

import * as React from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from "recharts";
import { cn } from "@/lib/utils";
import { formatNumber } from "@/lib/format";
import type {
  BugTrendPoint,
  CoverageTrendPoint,
  DistributionPoint,
  ExecutionTrendPoint
} from "@/lib/analytics";

/*
 * Colours reference the `--chart-*` tokens directly. SVG resolves CSS custom
 * properties, so the same chart repaints correctly when the theme flips without
 * re-rendering React.
 */
export const CHART_COLORS = [
  "hsl(var(--chart-1))",
  "hsl(var(--chart-2))",
  "hsl(var(--chart-3))",
  "hsl(var(--chart-4))",
  "hsl(var(--chart-5))",
  "hsl(var(--chart-6))"
];

const axisStyle = {
  tick: { fill: "hsl(var(--subtle-foreground))", fontSize: 11 },
  tickLine: false,
  axisLine: false
} as const;

const gridStroke = "hsl(var(--border))";

type TooltipEntry = {
  name?: string | number;
  value?: number | string;
  color?: string;
  dataKey?: string | number;
};

/** Shared tooltip so every chart in the product reads identically. */
function ChartTooltip({
  active,
  payload,
  label,
  valueFormatter,
  labelSuffix
}: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string | number;
  valueFormatter?: (value: number) => string;
  labelSuffix?: string;
}) {
  if (!active || !payload?.length) return null;

  return (
    <div className="rounded-lg border border-border bg-overlay px-3 py-2 shadow-lg">
      {label !== undefined ? (
        <p className="mb-1.5 text-2xs font-medium uppercase tracking-wider text-subtle-foreground">
          {label}
          {labelSuffix}
        </p>
      ) : null}
      <div className="space-y-1">
        {payload.map((entry, index) => {
          if (entry.value === undefined || entry.value === null) return null;
          const numeric = typeof entry.value === "number" ? entry.value : Number(entry.value);
          return (
            <div key={`${entry.dataKey}-${index}`} className="flex items-center gap-2 text-xs">
              <span
                className="size-2 shrink-0 rounded-full"
                style={{ background: entry.color }}
                aria-hidden
              />
              <span className="text-muted-foreground">{entry.name}</span>
              <span className="ml-auto font-medium tabular text-foreground">
                {valueFormatter && !Number.isNaN(numeric) ? valueFormatter(numeric) : entry.value}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const legendStyle = { fontSize: 11, color: "hsl(var(--muted-foreground))" };

function ChartFrame({
  height,
  className,
  children
}: {
  height: number;
  className?: string;
  children: React.ReactElement;
}) {
  return (
    <div className={cn("w-full", className)} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        {children}
      </ResponsiveContainer>
    </div>
  );
}

/* -- Execution trend ------------------------------------------------------- */

export function ExecutionTrendChart({
  data,
  height = 260,
  className
}: {
  data: ExecutionTrendPoint[];
  height?: number;
  className?: string;
}) {
  return (
    <ChartFrame height={height} className={className}>
      <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
        <defs>
          <linearGradient id="qa-passed" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="hsl(var(--chart-1))" stopOpacity={0.35} />
            <stop offset="100%" stopColor="hsl(var(--chart-1))" stopOpacity={0} />
          </linearGradient>
          <linearGradient id="qa-failed" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="hsl(var(--danger))" stopOpacity={0.28} />
            <stop offset="100%" stopColor="hsl(var(--danger))" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke={gridStroke} vertical={false} strokeDasharray="3 3" />
        <XAxis dataKey="label" {...axisStyle} minTickGap={24} />
        <YAxis {...axisStyle} width={48} allowDecimals={false} />
        <Tooltip content={<ChartTooltip valueFormatter={formatNumber} />} cursor={{ stroke: gridStroke }} />
        <Legend wrapperStyle={legendStyle} iconType="circle" iconSize={7} />
        <Area
          type="monotone"
          dataKey="passed"
          name="Passed"
          stroke="hsl(var(--chart-1))"
          fill="url(#qa-passed)"
          strokeWidth={2}
        />
        <Area
          type="monotone"
          dataKey="failed"
          name="Failed"
          stroke="hsl(var(--danger))"
          fill="url(#qa-failed)"
          strokeWidth={2}
        />
      </AreaChart>
    </ChartFrame>
  );
}

/** Pass-rate line. `connectNulls={false}` leaves gaps on days with no runs. */
export function PassRateChart({
  data,
  height = 220,
  className
}: {
  data: ExecutionTrendPoint[];
  height?: number;
  className?: string;
}) {
  return (
    <ChartFrame height={height} className={className}>
      <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
        <CartesianGrid stroke={gridStroke} vertical={false} strokeDasharray="3 3" />
        <XAxis dataKey="label" {...axisStyle} minTickGap={24} />
        <YAxis {...axisStyle} width={48} domain={[0, 100]} unit="%" />
        <Tooltip
          content={<ChartTooltip valueFormatter={(value) => `${value.toFixed(1)}%`} />}
          cursor={{ stroke: gridStroke }}
        />
        <Line
          type="monotone"
          dataKey="passRate"
          name="Pass rate"
          stroke="hsl(var(--chart-1))"
          strokeWidth={2}
          dot={false}
          activeDot={{ r: 4 }}
          connectNulls={false}
        />
      </LineChart>
    </ChartFrame>
  );
}

/* -- Bugs ------------------------------------------------------------------ */

export function BugTrendChart({
  data,
  height = 220,
  className
}: {
  data: BugTrendPoint[];
  height?: number;
  className?: string;
}) {
  return (
    <ChartFrame height={height} className={className}>
      <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
        <defs>
          <linearGradient id="qa-bugs" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="hsl(var(--chart-4))" stopOpacity={0.32} />
            <stop offset="100%" stopColor="hsl(var(--chart-4))" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke={gridStroke} vertical={false} strokeDasharray="3 3" />
        <XAxis dataKey="label" {...axisStyle} minTickGap={24} />
        <YAxis {...axisStyle} width={48} allowDecimals={false} />
        <Tooltip content={<ChartTooltip valueFormatter={formatNumber} />} cursor={{ stroke: gridStroke }} />
        <Legend wrapperStyle={legendStyle} iconType="circle" iconSize={7} />
        <Area
          type="monotone"
          dataKey="cumulative"
          name="Total reported"
          stroke="hsl(var(--chart-4))"
          fill="url(#qa-bugs)"
          strokeWidth={2}
        />
        <Line type="monotone" dataKey="opened" name="Opened" stroke="hsl(var(--danger))" strokeWidth={2} dot={false} />
      </AreaChart>
    </ChartFrame>
  );
}

/* -- Coverage -------------------------------------------------------------- */

export function CoverageTrendChart({
  data,
  height = 220,
  className
}: {
  data: CoverageTrendPoint[];
  height?: number;
  className?: string;
}) {
  return (
    <ChartFrame height={height} className={className}>
      <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
        <CartesianGrid stroke={gridStroke} vertical={false} strokeDasharray="3 3" />
        <XAxis dataKey="label" {...axisStyle} minTickGap={20} />
        <YAxis {...axisStyle} width={48} domain={[0, 100]} unit="%" />
        <Tooltip
          content={<ChartTooltip valueFormatter={(value) => `${value}%`} />}
          cursor={{ stroke: gridStroke }}
        />
        <Legend wrapperStyle={legendStyle} iconType="circle" iconSize={7} />
        <Line type="monotone" dataKey="pages" name="Pages" stroke="hsl(var(--chart-1))" strokeWidth={2} dot={{ r: 2.5 }} connectNulls />
        <Line type="monotone" dataKey="forms" name="Forms" stroke="hsl(var(--chart-2))" strokeWidth={2} dot={{ r: 2.5 }} connectNulls />
        <Line type="monotone" dataKey="buttons" name="Buttons" stroke="hsl(var(--chart-3))" strokeWidth={2} dot={{ r: 2.5 }} connectNulls />
      </LineChart>
    </ChartFrame>
  );
}

/* -- Distributions --------------------------------------------------------- */

export function DistributionBarChart({
  data,
  height = 240,
  horizontal = false,
  className
}: {
  data: DistributionPoint[];
  height?: number;
  horizontal?: boolean;
  className?: string;
}) {
  return (
    <ChartFrame height={height} className={className}>
      <BarChart
        data={data}
        layout={horizontal ? "vertical" : "horizontal"}
        margin={{ top: 8, right: 12, bottom: 0, left: horizontal ? 8 : -16 }}
      >
        <CartesianGrid stroke={gridStroke} vertical={horizontal} horizontal={!horizontal} strokeDasharray="3 3" />
        {horizontal ? (
          <>
            <XAxis type="number" {...axisStyle} allowDecimals={false} />
            <YAxis type="category" dataKey="name" {...axisStyle} width={110} />
          </>
        ) : (
          <>
            <XAxis dataKey="name" {...axisStyle} interval={0} angle={-20} textAnchor="end" height={54} />
            <YAxis {...axisStyle} width={48} allowDecimals={false} />
          </>
        )}
        <Tooltip
          content={<ChartTooltip valueFormatter={formatNumber} />}
          cursor={{ fill: "hsl(var(--surface-3))" }}
        />
        <Bar dataKey="value" name="Count" radius={horizontal ? [0, 5, 5, 0] : [5, 5, 0, 0]} maxBarSize={44}>
          {data.map((entry, index) => (
            <Cell key={entry.name} fill={CHART_COLORS[index % CHART_COLORS.length]} />
          ))}
        </Bar>
      </BarChart>
    </ChartFrame>
  );
}

export function DonutChart({
  data,
  height = 240,
  centerLabel,
  centerValue,
  className
}: {
  data: DistributionPoint[];
  height?: number;
  centerLabel?: string;
  centerValue?: string;
  className?: string;
}) {
  return (
    <div className={cn("relative w-full", className)} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="name"
            innerRadius="62%"
            outerRadius="88%"
            paddingAngle={2}
            stroke="hsl(var(--surface-1))"
            strokeWidth={2}
          >
            {data.map((entry, index) => (
              <Cell key={entry.name} fill={CHART_COLORS[index % CHART_COLORS.length]} />
            ))}
          </Pie>
          <Tooltip content={<ChartTooltip valueFormatter={formatNumber} />} />
          <Legend wrapperStyle={legendStyle} iconType="circle" iconSize={7} />
        </PieChart>
      </ResponsiveContainer>
      {centerValue ? (
        // Offset upward to clear the legend that sits under the ring.
        <div className="pointer-events-none absolute inset-x-0 top-[38%] -translate-y-1/2 text-center">
          <p className="text-xl font-semibold tabular">{centerValue}</p>
          {centerLabel ? <p className="text-2xs text-subtle-foreground">{centerLabel}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

/* -- Sparkline ------------------------------------------------------------- */

/** Re-exported from a Recharts-free module so importing it stays cheap. */
export { Sparkline } from "@/components/charts/sparkline";
