import * as React from "react";
import { cn } from "@/lib/utils";

const tones = {
  green: "border-emerald-400/25 bg-emerald-400/10 text-emerald-200",
  cyan: "border-cyan-400/25 bg-cyan-400/10 text-cyan-100",
  amber: "border-amber-400/25 bg-amber-400/10 text-amber-100",
  red: "border-red-400/25 bg-red-400/10 text-red-100",
  neutral: "border-white/12 bg-white/[0.04] text-muted-foreground"
};

export function Badge({
  className,
  tone = "neutral",
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { tone?: keyof typeof tones }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium",
        tones[tone],
        className
      )}
      {...props}
    />
  );
}
