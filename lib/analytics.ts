import type { BugReport, Execution, TestCase, WebsiteScan } from "@/lib/api/types";

/**
 * Derived analytics.
 *
 * The backend exposes no time-series endpoint — `/dashboard` returns lifetime
 * totals only. Everything here is aggregated client-side from records the API
 * genuinely returns (each carries `created_at` plus its own counters), so no
 * value is invented. When there are no records, these return empty series and
 * the caller renders an empty state rather than a flat fake line.
 */

const DAY_MS = 86_400_000;

function startOfDay(date: Date) {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

/** Ascending list of day buckets ending today. */
function dayBuckets(days: number) {
  const today = startOfDay(new Date());
  return Array.from({ length: days }, (_, index) => {
    const date = new Date(today.getTime() - (days - 1 - index) * DAY_MS);
    return { date, key: date.toISOString().slice(0, 10) };
  });
}

function bucketKey(timestamp: string) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return null;
  return startOfDay(date).toISOString().slice(0, 10);
}

export type ExecutionTrendPoint = {
  date: string;
  label: string;
  passed: number;
  failed: number;
  skipped: number;
  runs: number;
  passRate: number | null;
};

/**
 * Daily pass/fail totals. Days with no runs report `passRate: null` so the
 * chart can break the line instead of drawing a misleading 0%.
 */
export function buildExecutionTrend(executions: Execution[], days = 30): ExecutionTrendPoint[] {
  if (executions.length === 0) return [];

  const buckets = new Map<string, { passed: number; failed: number; skipped: number; runs: number }>();

  executions.forEach((execution) => {
    const key = bucketKey(execution.created_at);
    if (!key) return;
    const current = buckets.get(key) ?? { passed: 0, failed: 0, skipped: 0, runs: 0 };
    current.passed += execution.passed_tests;
    current.failed += execution.failed_tests;
    current.skipped += execution.skipped_tests;
    current.runs += 1;
    buckets.set(key, current);
  });

  return dayBuckets(days).map(({ date, key }) => {
    const entry = buckets.get(key) ?? { passed: 0, failed: 0, skipped: 0, runs: 0 };
    const executed = entry.passed + entry.failed;
    return {
      date: key,
      label: date.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
      passed: entry.passed,
      failed: entry.failed,
      skipped: entry.skipped,
      runs: entry.runs,
      passRate: executed > 0 ? Number(((entry.passed / executed) * 100).toFixed(1)) : null
    };
  });
}

export type BugTrendPoint = {
  date: string;
  label: string;
  opened: number;
  /** Running total of bugs created up to and including this day. */
  cumulative: number;
};

/**
 * Bugs opened per day. Only "opened" is derivable — the API has no PATCH, so
 * `created_at` is the sole lifecycle timestamp and close events are unknowable.
 */
export function buildBugTrend(bugs: BugReport[], days = 30): BugTrendPoint[] {
  if (bugs.length === 0) return [];

  const buckets = new Map<string, number>();
  bugs.forEach((bug) => {
    const key = bucketKey(bug.created_at);
    if (!key) return;
    buckets.set(key, (buckets.get(key) ?? 0) + 1);
  });

  const windowStart = startOfDay(new Date()).getTime() - (days - 1) * DAY_MS;
  let cumulative = bugs.filter((bug) => new Date(bug.created_at).getTime() < windowStart).length;

  return dayBuckets(days).map(({ date, key }) => {
    const opened = buckets.get(key) ?? 0;
    cumulative += opened;
    return {
      date: key,
      label: date.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
      opened,
      cumulative
    };
  });
}

export type DistributionPoint = { name: string; value: number };

/** Counts occurrences of a field, sorted high to low. */
export function buildDistribution<T>(
  rows: T[],
  accessor: (row: T) => string | null | undefined,
  limit = 8
): DistributionPoint[] {
  const counts = new Map<string, number>();
  rows.forEach((row) => {
    const raw = accessor(row);
    if (!raw) return;
    const key = raw.trim();
    if (!key) return;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  });

  return Array.from(counts.entries())
    .map(([name, value]) => ({ name, value }))
    .sort((left, right) => right.value - left.value)
    .slice(0, limit);
}

/** Browser usage across runs. `browsers` is a list per execution. */
export function buildBrowserDistribution(executions: Execution[]): DistributionPoint[] {
  const counts = new Map<string, number>();
  executions.forEach((execution) => {
    execution.browsers.forEach((browser) => {
      const key = browser.trim();
      if (!key) return;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    });
  });

  return Array.from(counts.entries())
    .map(([name, value]) => ({ name, value }))
    .sort((left, right) => right.value - left.value);
}

export type CoverageTrendPoint = {
  date: string;
  label: string;
  pages: number | null;
  forms: number | null;
  buttons: number | null;
};

/**
 * Coverage over time from each stored scan's `coverage_map`. One point per
 * scan, not per day — scans are discrete events and interpolating between them
 * would imply measurements that never happened.
 */
export function buildCoverageTrend(scans: WebsiteScan[], limit = 20): CoverageTrendPoint[] {
  return [...scans]
    .filter((scan) => scan.coverage_map && Object.keys(scan.coverage_map).length > 0)
    .sort((left, right) => new Date(left.created_at).getTime() - new Date(right.created_at).getTime())
    .slice(-limit)
    .map((scan) => ({
      date: scan.created_at,
      label: new Date(scan.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric" }),
      pages: scan.coverage_map.pages?.percent ?? null,
      forms: scan.coverage_map.forms?.percent ?? null,
      buttons: scan.coverage_map.buttons?.percent ?? null
    }));
}

/**
 * Pass rate for the N most recent runs versus the N before them.
 * Returns `null` when there is not enough history for an honest comparison.
 */
export function buildPassRateDelta(executions: Execution[], window = 10) {
  const sorted = [...executions].sort(
    (left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime()
  );
  if (sorted.length < window * 2) return null;

  const rateOf = (slice: Execution[]) => {
    const passed = slice.reduce((sum, execution) => sum + execution.passed_tests, 0);
    const failed = slice.reduce((sum, execution) => sum + execution.failed_tests, 0);
    const executed = passed + failed;
    return executed > 0 ? (passed / executed) * 100 : null;
  };

  const recent = rateOf(sorted.slice(0, window));
  const previous = rateOf(sorted.slice(window, window * 2));
  if (recent === null || previous === null) return null;

  return { recent, previous, delta: recent - previous };
}

/**
 * Modules ranked by failure volume, keyed by branch.
 *
 * `branch` is the only grouping dimension executions carry — there is no
 * per-test-result table, so failures cannot be attributed to a file or suite.
 */
export function buildFailingBranches(executions: Execution[], limit = 6) {
  const groups = new Map<string, { failed: number; total: number; runs: number }>();

  executions.forEach((execution) => {
    if (execution.failed_tests <= 0) return;
    const key = execution.branch?.trim() || "unspecified branch";
    const current = groups.get(key) ?? { failed: 0, total: 0, runs: 0 };
    current.failed += execution.failed_tests;
    current.total += execution.total_tests;
    current.runs += 1;
    groups.set(key, current);
  });

  return Array.from(groups.entries())
    .map(([name, stats]) => ({
      name,
      ...stats,
      failureRate: stats.total > 0 ? (stats.failed / stats.total) * 100 : 0
    }))
    .sort((left, right) => right.failed - left.failed)
    .slice(0, limit);
}

/** Sparkline input: total tests per run, oldest to newest. */
export function buildExecutionSparkline(executions: Execution[], limit = 20) {
  return [...executions]
    .sort((left, right) => new Date(left.created_at).getTime() - new Date(right.created_at).getTime())
    .slice(-limit)
    .map((execution) => {
      const executed = execution.passed_tests + execution.failed_tests;
      return executed > 0 ? (execution.passed_tests / executed) * 100 : 0;
    });
}

/**
 * A composite 0–100 quality score.
 *
 * Deliberately transparent: the caller receives the component parts so the UI
 * can show how the number was reached instead of presenting a black box.
 * Returns `null` when there are no executions to score.
 */
export function buildQualityScore(input: {
  passRate: number | null;
  openBugs: number;
  totalBugs: number;
  totalExecutions: number;
}) {
  if (input.totalExecutions === 0 || input.passRate === null) return null;

  const passComponent = input.passRate;
  const bugComponent =
    input.totalBugs === 0 ? 100 : Math.max(0, 100 - (input.openBugs / input.totalBugs) * 100);

  // Pass rate dominates; open-bug ratio adjusts it.
  const score = Math.round(passComponent * 0.7 + bugComponent * 0.3);

  return {
    score: Math.max(0, Math.min(100, score)),
    passComponent: Math.round(passComponent),
    bugComponent: Math.round(bugComponent)
  };
}

/** Test cases created per day, for the generator's activity view. */
export function buildTestCaseTrend(testCases: TestCase[], days = 30) {
  if (testCases.length === 0) return [];

  const buckets = new Map<string, number>();
  testCases.forEach((testCase) => {
    const key = bucketKey(testCase.created_at);
    if (!key) return;
    buckets.set(key, (buckets.get(key) ?? 0) + 1);
  });

  return dayBuckets(days).map(({ date, key }) => ({
    date: key,
    label: date.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
    created: buckets.get(key) ?? 0
  }));
}
