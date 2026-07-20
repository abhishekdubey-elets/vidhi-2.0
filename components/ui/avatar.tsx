import * as React from "react";
import { cn } from "@/lib/utils";
import { initialsOf } from "@/lib/format";

const sizes = {
  xs: "size-5 text-[0.5rem]",
  sm: "size-6 text-2xs",
  md: "size-8 text-xs",
  lg: "size-10 text-sm",
  xl: "size-12 text-base"
} as const;

/**
 * Deterministic tint from the identifier, so the same user keeps the same
 * colour across sessions and screens.
 */
function tintFor(seed: string) {
  const palette = [
    "bg-chart-1/15 text-chart-1",
    "bg-chart-2/15 text-chart-2",
    "bg-chart-3/15 text-chart-3",
    "bg-chart-4/15 text-chart-4",
    "bg-chart-5/15 text-chart-5",
    "bg-chart-6/15 text-chart-6"
  ];
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) >>> 0;
  }
  return palette[hash % palette.length];
}

export function Avatar({
  name,
  src,
  size = "md",
  className,
  square = false
}: {
  name: string | null | undefined;
  src?: string | null;
  size?: keyof typeof sizes;
  className?: string;
  /** Rounded-square reads as an organisation/workspace rather than a person. */
  square?: boolean;
}) {
  const label = name ?? "Unknown";
  const shape = square ? "rounded-md" : "rounded-full";

  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- avatars come from arbitrary provider hosts
      <img
        src={src}
        alt={label}
        className={cn("shrink-0 object-cover ring-1 ring-border", sizes[size], shape, className)}
      />
    );
  }

  return (
    <span
      aria-hidden
      title={label}
      className={cn(
        "grid shrink-0 place-items-center font-semibold uppercase ring-1 ring-border",
        sizes[size],
        shape,
        tintFor(label),
        className
      )}
    >
      {initialsOf(label)}
    </span>
  );
}
