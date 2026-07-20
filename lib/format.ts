/** Formatting helpers shared across every screen. */

const numberFormatter = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const compactFormatter = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const percentFormatter = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });

export function formatNumber(value: number) {
  return numberFormatter.format(value);
}

/** `12400` → `12.4K`. Used where column width is constrained. */
export function formatCompact(value: number) {
  return compactFormatter.format(value);
}

/** Renders a nullable rate as `94.2%`, or an em dash when there is no data. */
export function formatPercent(value: number | null | undefined, fallback = "—") {
  if (value === null || value === undefined || Number.isNaN(value)) return fallback;
  return `${percentFormatter.format(value)}%`;
}

/**
 * Human duration from seconds. Keeps two units at most so the value stays
 * scannable in a table cell: `1h 12m`, `4m 30s`, `820ms`.
 */
export function formatDuration(seconds: number | null | undefined) {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return "—";
  if (seconds <= 0) return "0s";
  if (seconds < 1) return `${Math.round(seconds * 1000)}ms`;

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);

  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  if (minutes > 0) return secs > 0 ? `${minutes}m ${secs}s` : `${minutes}m`;
  return `${secs}s`;
}

const dateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short"
});
const dateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const shortDateFormatter = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

function toDate(value: string | Date | null | undefined) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDateTime(value: string | Date | null | undefined, fallback = "—") {
  const date = toDate(value);
  return date ? dateTimeFormatter.format(date) : fallback;
}

export function formatDate(value: string | Date | null | undefined, fallback = "—") {
  const date = toDate(value);
  return date ? dateFormatter.format(date) : fallback;
}

export function formatShortDate(value: string | Date | null | undefined, fallback = "—") {
  const date = toDate(value);
  return date ? shortDateFormatter.format(date) : fallback;
}

const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 31_536_000],
  ["month", 2_592_000],
  ["week", 604_800],
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60]
];

const relativeFormatter = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

/** `2 hours ago` / `in 3 days`. Falls back to "just now" under a minute. */
export function formatRelativeTime(value: string | Date | null | undefined, fallback = "—") {
  const date = toDate(value);
  if (!date) return fallback;

  const deltaSeconds = (date.getTime() - Date.now()) / 1000;
  const absolute = Math.abs(deltaSeconds);

  if (absolute < 60) return "just now";

  for (const [unit, secondsInUnit] of RELATIVE_UNITS) {
    if (absolute >= secondsInUnit) {
      return relativeFormatter.format(Math.round(deltaSeconds / secondsInUnit), unit);
    }
  }

  return "just now";
}

/** Short git sha for display; returns an em dash for missing values. */
export function formatSha(sha: string | null | undefined, length = 7) {
  if (!sha) return "—";
  return sha.slice(0, length);
}

export function formatBytes(bytes: number | null | undefined) {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return "—";
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${numberFormatter.format(bytes / 1024 ** exponent)} ${units[exponent]}`;
}

/** Turns `qa_engineer` / `completed_with_errors` into `Qa engineer` style labels. */
export function humanizeToken(value: string | null | undefined, fallback = "—") {
  if (!value) return fallback;
  const spaced = value.replace(/[_-]+/g, " ").trim();
  if (!spaced) return fallback;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Two-letter monogram for avatars, derived from a name or email. */
export function initialsOf(value: string | null | undefined, fallback = "?") {
  if (!value) return fallback;
  const cleaned = value.split("@")[0].replace(/[._-]+/g, " ").trim();
  if (!cleaned) return fallback;
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Safe percentage that never divides by zero and clamps to 0–100. */
export function ratioToPercent(numerator: number, denominator: number) {
  if (!denominator) return 0;
  return Math.max(0, Math.min(100, (numerator / denominator) * 100));
}
