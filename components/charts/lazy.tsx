"use client";

import dynamic from "next/dynamic";
import { SkeletonChart } from "@/components/ui/skeleton";

/**
 * Recharts pulls in d3 scales, shapes and the responsive container observer —
 * roughly 100 kB gzipped. Charts are below the fold on every screen that uses
 * them, so they load as a separate chunk with a shaped skeleton in their place.
 *
 * `ssr: false` because ResponsiveContainer measures the DOM and renders nothing
 * useful on the server anyway.
 */

const chartFallback = (height: number) => {
  const Fallback = () => <SkeletonChart height={height} />;
  Fallback.displayName = "ChartFallback";
  return Fallback;
};

export const ExecutionTrendChart = dynamic(
  () => import("@/components/charts").then((mod) => mod.ExecutionTrendChart),
  { ssr: false, loading: chartFallback(260) }
);

export const PassRateChart = dynamic(
  () => import("@/components/charts").then((mod) => mod.PassRateChart),
  { ssr: false, loading: chartFallback(220) }
);

export const BugTrendChart = dynamic(
  () => import("@/components/charts").then((mod) => mod.BugTrendChart),
  { ssr: false, loading: chartFallback(220) }
);

export const CoverageTrendChart = dynamic(
  () => import("@/components/charts").then((mod) => mod.CoverageTrendChart),
  { ssr: false, loading: chartFallback(220) }
);

export const DistributionBarChart = dynamic(
  () => import("@/components/charts").then((mod) => mod.DistributionBarChart),
  { ssr: false, loading: chartFallback(240) }
);

export const DonutChart = dynamic(
  () => import("@/components/charts").then((mod) => mod.DonutChart),
  { ssr: false, loading: chartFallback(240) }
);

/** Sparkline is hand-drawn SVG with no chart-library dependency — re-export it directly. */
export { Sparkline } from "@/components/charts/sparkline";
