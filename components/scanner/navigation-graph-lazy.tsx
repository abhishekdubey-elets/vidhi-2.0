"use client";

import dynamic from "next/dynamic";
import { Loader2 } from "lucide-react";

/**
 * ReactFlow plus its stylesheet is ~50 kB gzipped and is only reachable behind
 * the scanner's "Navigation graph" tab, so it is split out of the page bundle
 * and fetched on demand. `ssr: false` because the layout engine needs real
 * element measurements.
 */
export const NavigationGraph = dynamic(
  () => import("@/components/scanner/navigation-graph").then((mod) => mod.NavigationGraph),
  {
    ssr: false,
    loading: () => (
      <div className="grid h-[520px] place-items-center rounded-lg border border-border bg-surface-2">
        <div className="flex flex-col items-center gap-2.5 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" aria-hidden />
          <p className="text-xs">Loading graph…</p>
        </div>
      </div>
    )
  }
);
