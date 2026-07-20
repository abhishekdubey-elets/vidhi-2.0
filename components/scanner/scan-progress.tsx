"use client";

import * as React from "react";
import { Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Progress } from "@/components/ui/progress";
import { formatDuration } from "@/lib/format";

/**
 * Live scan feedback.
 *
 * The crawl endpoint is synchronous and reports nothing until it finishes, so
 * there is no real percentage to show. The bar is therefore indeterminate and
 * the stage list is labelled as the phases the crawler moves through — with the
 * elapsed timer being the one genuinely measured value on screen.
 */

const STAGES = [
  { label: "Resolving target", detail: "Fetching the root URL" },
  { label: "Crawling pages", detail: "Following same-origin links" },
  { label: "Extracting elements", detail: "Forms, buttons and dropdowns" },
  { label: "Building maps", detail: "Flow graph and coverage" }
];

/** Advances the stage indicator on a fixed cadence, purely as an activity cue. */
const STAGE_INTERVAL_MS = 4000;

export function ScanProgress({ url, className }: { url: string; className?: string }) {
  const [elapsed, setElapsed] = React.useState(0);

  React.useEffect(() => {
    const started = Date.now();
    const timer = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - started) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Hold on the final stage rather than looping back to the start.
  const stageIndex = Math.min(
    Math.floor((elapsed * 1000) / STAGE_INTERVAL_MS),
    STAGES.length - 1
  );

  return (
    <div className={cn("rounded-lg border border-border bg-surface-1 p-5 shadow-sm", className)}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-pulse-ring rounded-full bg-primary opacity-70" />
              <span className="relative inline-flex size-2 rounded-full bg-primary" />
            </span>
            <p className="text-sm font-semibold">Scan in progress</p>
          </div>
          <p className="mt-1 truncate text-xs text-muted-foreground" title={url}>
            {url}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-lg font-semibold tabular">{formatDuration(elapsed)}</p>
          <p className="text-2xs text-subtle-foreground">elapsed</p>
        </div>
      </div>

      <Progress value={null} className="mt-4" label="Scanning website" />

      <ol className="mt-4 space-y-2.5">
        {STAGES.map((stage, index) => {
          const done = index < stageIndex;
          const active = index === stageIndex;
          return (
            <li key={stage.label} className="flex items-start gap-2.5">
              <span
                className={cn(
                  "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border transition-colors",
                  done && "border-success bg-success text-success-foreground",
                  active && "border-primary text-primary",
                  !done && !active && "border-border text-subtle-foreground"
                )}
              >
                {done ? (
                  <Check className="size-2.5" aria-hidden />
                ) : active ? (
                  <Loader2 className="size-2.5 animate-spin" aria-hidden />
                ) : null}
              </span>
              <span className="min-w-0">
                <span
                  className={cn(
                    "block text-xs font-medium",
                    done || active ? "text-foreground" : "text-subtle-foreground"
                  )}
                >
                  {stage.label}
                </span>
                <span className="block text-2xs text-subtle-foreground">{stage.detail}</span>
              </span>
            </li>
          );
        })}
      </ol>

      <p className="mt-4 border-t border-border pt-3 text-2xs leading-4 text-subtle-foreground">
        The crawl runs synchronously and reports results only on completion, so stage timing is
        indicative. Large sites can take several minutes.
      </p>
    </div>
  );
}
