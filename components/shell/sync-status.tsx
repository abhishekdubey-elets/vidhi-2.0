"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { GitBranch } from "lucide-react";
import { cn } from "@/lib/utils";
import { useQuery } from "@/hooks/use-query";
import { getGithubAppStatus, keys } from "@/lib/api/endpoints";
import type { GitHubAppStatus } from "@/lib/api/types";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { Tooltip } from "@/components/ui/tooltip";
import { formatRelativeTime } from "@/lib/format";

/**
 * Live repository-sync indicator, backed by
 * `GET /integrations/github-app/status` — a real count of received webhook
 * deliveries and the timestamp of the most recent one.
 */
export function SyncStatus() {
  const { authenticated } = useWorkspace();

  const { data, error } = useQuery<GitHubAppStatus>(keys.githubAppStatus(), getGithubAppStatus, {
    enabled: authenticated,
    staleTime: 60_000,
    refetchInterval: 120_000
  });

  // Say nothing at all rather than show a false "disconnected" while loading or
  // when the endpoint itself is unavailable.
  if (error || !data || !data.configured) return null;

  const connected = data.installed;

  const tooltip = connected ? (
    <span className="block space-y-0.5">
      <span className="block font-medium">
        {data.account_login ? `Connected to ${data.account_login}` : "GitHub App installed"}
      </span>
      <span className="block text-subtle-foreground">
        {data.webhook_events_received} webhook {data.webhook_events_received === 1 ? "event" : "events"} received
      </span>
      {data.latest_webhook_at ? (
        <span className="block text-subtle-foreground">
          Last event {formatRelativeTime(data.latest_webhook_at)}
          {data.latest_webhook_event ? ` · ${data.latest_webhook_event}` : ""}
        </span>
      ) : (
        <span className="block text-subtle-foreground">No webhook events yet</span>
      )}
    </span>
  ) : (
    "GitHub App is configured but not installed. Install it to sync repositories."
  );

  return (
    <Tooltip content={tooltip} side="bottom">
      <Link
        href={"/integrations" as Route}
        aria-label={connected ? "Repository sync connected" : "Repository sync not installed"}
        className={cn(
          "hidden items-center gap-1.5 rounded-md border px-2 py-1.5 text-2xs font-medium transition sm:flex",
          connected
            ? "border-success/25 bg-success/10 text-success hover:bg-success/15"
            : "border-warning/25 bg-warning/10 text-warning hover:bg-warning/15"
        )}
      >
        <GitBranch className="size-3" aria-hidden />
        <span className="hidden lg:inline">{connected ? "Synced" : "Not installed"}</span>
      </Link>
    </Tooltip>
  );
}
