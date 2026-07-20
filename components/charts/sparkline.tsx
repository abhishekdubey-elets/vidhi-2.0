import { cn } from "@/lib/utils";

/**
 * Inline trend line, drawn as raw SVG.
 *
 * Deliberately kept in its own module with no chart-library import: it is used
 * by `MetricCard`, which appears on nearly every screen. Pulling it from the
 * Recharts barrel would drag ~100 kB of chart code into every one of them.
 */
export function Sparkline({
  values,
  width = 96,
  height = 28,
  tone = "primary",
  className
}: {
  values: number[];
  width?: number;
  height?: number;
  tone?: "primary" | "success" | "danger" | "warning";
  className?: string;
}) {
  if (values.length < 2) return null;

  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const step = width / (values.length - 1);

  const points = values.map((value, index) => {
    const x = index * step;
    // Inset by 2px top and bottom so the stroke is never clipped.
    const y = height - 2 - ((value - min) / span) * (height - 4);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });

  const stroke = {
    primary: "stroke-primary",
    success: "stroke-success",
    danger: "stroke-danger",
    warning: "stroke-warning"
  }[tone];

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={cn("overflow-visible", className)}
      aria-hidden
    >
      <polyline
        points={points.join(" ")}
        fill="none"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={stroke}
      />
      <circle
        cx={(values.length - 1) * step}
        cy={height - 2 - ((values[values.length - 1] - min) / span) * (height - 4)}
        r={2.25}
        className={cn(stroke, "fill-current")}
      />
    </svg>
  );
}
