"use client";

import * as React from "react";
import {
  CheckCircle2,
  Copy,
  GitCommitHorizontal,
  GitMerge,
  GitPullRequest,
  RotateCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
  Webhook
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useMutation, useQuery } from "@/hooks/use-query";
import {
  getRepositoryWebhook,
  keys,
  redeliverRepositoryWebhook,
  syncRepositoryWebhook,
  testRepositoryWebhook
} from "@/lib/api/endpoints";
import type { RepositoryWebhook, WebhookStatusKind } from "@/lib/api/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SkeletonList } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { formatDateTime, formatRelativeTime, humanizeToken } from "@/lib/format";

const STATUS_META: Record<
  WebhookStatusKind,
  { label: string; tone: "success" | "warning" | "danger" | "neutral"; Icon: typeof ShieldCheck }
> = {
  healthy: { label: "Healthy", tone: "success", Icon: ShieldCheck },
  unreachable: { label: "Unreachable", tone: "danger", Icon: ShieldAlert },
  invalid_secret: { label: "Invalid secret", tone: "danger", Icon: ShieldAlert },
  no_deliveries: { label: "No deliveries yet", tone: "warning", Icon: Webhook },
  not_configured: { label: "Not configured", tone: "neutral", Icon: TriangleAlert },
  error: { label: "Error", tone: "danger", Icon: TriangleAlert }
};

/** The pipeline triggers a user can opt into, in display order. */
const TRIGGER_OPTIONS: { value: string; label: string; hint: string; Icon: LucideIcon }[] = [
  { value: "push", label: "Every push", hint: "Run on every commit pushed to a branch", Icon: GitCommitHorizontal },
  { value: "pull_request", label: "Every pull request", hint: "Run when a PR is opened or updated", Icon: GitPullRequest },
  { value: "merge", label: "Every merge", hint: "Run only when a pull request is merged", Icon: GitMerge }
];

function sameTriggers(a: string[], b: string[]) {
  const left = [...a].sort().join(",");
  const right = [...b].sort().join(",");
  return left === right;
}

/**
 * Automatically managed webhook for a repository.
 *
 * The webhook is created, updated and deleted for the user as repositories are
 * connected and disconnected — this panel is the observability surface: it shows
 * the real delivery health reported by the provider, never a fabricated status.
 */
export function WebhookPanel({
  projectId,
  repositoryId,
  provider
}: {
  projectId: string;
  repositoryId: string;
  provider: string;
}) {
  const toast = useToast();

  const webhook = useQuery<RepositoryWebhook>(
    keys.repositoryWebhook(projectId, repositoryId),
    () => getRepositoryWebhook(projectId, repositoryId),
    { enabled: Boolean(projectId && repositoryId), refetchInterval: 30_000 }
  );

  const sync = useMutation(() => syncRepositoryWebhook(projectId, repositoryId));
  const test = useMutation(() => testRepositoryWebhook(projectId, repositoryId));
  const redeliver = useMutation(() => redeliverRepositoryWebhook(projectId, repositoryId));

  const data = webhook.data;
  const meta = data ? STATUS_META[data.status] ?? STATUS_META.error : STATUS_META.not_configured;
  const configured = Boolean(data?.configured);

  // Local trigger selection, seeded from the server and saved on demand.
  const serverTriggers = React.useMemo(() => data?.triggers ?? [], [data?.triggers]);
  const [triggers, setTriggers] = React.useState<string[]>([]);
  React.useEffect(() => {
    setTriggers(serverTriggers);
  }, [serverTriggers]);

  const triggersDirty = data ? !sameTriggers(triggers, serverTriggers) : false;
  const saveTriggers = useMutation(() => syncRepositoryWebhook(projectId, repositoryId, triggers));

  function toggleTrigger(value: string) {
    setTriggers((current) =>
      current.includes(value) ? current.filter((item) => item !== value) : [...current, value]
    );
  }

  async function onSaveTriggers() {
    if (triggers.length === 0) {
      toast.error("Pick at least one trigger", "The pipeline needs at least one event to run on.");
      return;
    }
    const result = await saveTriggers.mutate();
    if (result) {
      webhook.refetch();
      toast.success("Triggers updated", "The webhook now runs the pipeline on the selected events.");
    } else {
      toast.error("Update failed", "The trigger change could not be applied.");
    }
  }

  async function onSync() {
    const result = await sync.mutate();
    if (result) {
      webhook.refetch();
      toast.success("Webhook synced", "The webhook was created or updated to match this server.");
    } else {
      toast.error("Sync failed", "The webhook could not be provisioned. See the status message.");
    }
  }

  async function onTest() {
    const result = await test.mutate();
    if (result) {
      toast.success("Test ping sent", "GitHub will attempt a delivery; refresh in a moment.");
      window.setTimeout(() => webhook.refetch(), 2500);
    } else {
      toast.error("Test failed", "The test ping could not be sent.");
    }
  }

  async function onRedeliver() {
    const result = await redeliver.mutate();
    if (result) {
      toast.success("Redelivery requested", "The most recent delivery is being retried.");
      window.setTimeout(() => webhook.refetch(), 2500);
    } else {
      toast.error("Redelivery failed", "There may be no prior delivery to retry.");
    }
  }

  function copyUrl() {
    if (data?.callback_url) {
      void navigator.clipboard?.writeText(data.callback_url);
      toast.success("Copied", "Callback URL copied to the clipboard.");
    }
  }

  return (
    <Card>
      <CardHeader
        action={
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={onSync} loading={sync.isPending} loadingText="Syncing…">
              <RotateCw />
              Re-sync
            </Button>
          </div>
        }
      >
        <CardTitle className="flex items-center gap-2">
          <Webhook className="size-4 text-muted-foreground" aria-hidden />
          Webhook
        </CardTitle>
        <CardDescription>
          Created and kept in sync automatically. You never configure this by hand.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {webhook.isLoading ? (
          <SkeletonList rows={3} />
        ) : provider !== "github" ? (
          <p className="text-xs text-muted-foreground">
            Automatic webhook management is available for GitHub repositories.
          </p>
        ) : (
          <>
            {/* Status + message */}
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={meta.tone} size="pill">
                <meta.Icon className="size-3" aria-hidden />
                {meta.label}
              </Badge>
              {data?.active ? (
                <Badge tone="neutral" size="sm">
                  <CheckCircle2 className="size-3" aria-hidden />
                  Active
                </Badge>
              ) : configured ? (
                <Badge tone="warning" size="sm">
                  Disabled
                </Badge>
              ) : null}
              {data?.secret_configured === false ? (
                <Badge tone="danger" size="sm">
                  Signing secret not set
                </Badge>
              ) : null}
            </div>
            {data?.message ? <p className="text-xs leading-5 text-muted-foreground">{data.message}</p> : null}

            {/* Pipeline triggers */}
            <Detail label="Run the pipeline on">
              <div className="flex flex-col gap-1.5">
                {TRIGGER_OPTIONS.map((option) => {
                  const active = triggers.includes(option.value);
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="switch"
                      aria-checked={active}
                      onClick={() => toggleTrigger(option.value)}
                      className={`flex items-center gap-2.5 rounded-md border px-3 py-2 text-left transition ${
                        active
                          ? "border-primary/40 bg-primary/[0.07]"
                          : "border-border bg-surface-2 hover:bg-surface-3"
                      }`}
                    >
                      <option.Icon
                        className={`size-4 shrink-0 ${active ? "text-primary" : "text-subtle-foreground"}`}
                        aria-hidden
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-medium">{option.label}</span>
                        <span className="block text-2xs text-subtle-foreground">{option.hint}</span>
                      </span>
                      <span
                        className={`grid size-4 shrink-0 place-items-center rounded-full border ${
                          active ? "border-primary bg-primary text-primary-foreground" : "border-border-strong"
                        }`}
                      >
                        {active ? <CheckCircle2 className="size-3" aria-hidden /> : null}
                      </span>
                    </button>
                  );
                })}
              </div>
              {triggersDirty ? (
                <div className="mt-2 flex items-center gap-2">
                  <Button size="sm" onClick={onSaveTriggers} loading={saveTriggers.isPending} loadingText="Saving…">
                    Save triggers
                  </Button>
                  <button
                    type="button"
                    onClick={() => setTriggers(serverTriggers)}
                    className="text-2xs text-muted-foreground transition hover:text-foreground"
                  >
                    Reset
                  </button>
                </div>
              ) : null}
            </Detail>

            {/* Callback URL */}
            <Detail label="Callback URL">
              {data?.callback_url ? (
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded bg-surface-2 px-2 py-1 font-mono text-2xs">
                    {data.callback_url}
                  </code>
                  <button
                    type="button"
                    onClick={copyUrl}
                    aria-label="Copy callback URL"
                    className="grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground transition hover:bg-surface-3 hover:text-foreground"
                  >
                    <Copy className="size-3.5" />
                  </button>
                </div>
              ) : (
                <span className="text-2xs text-subtle-foreground">
                  Not configured on this server (set QAUTOAI_GITHUB_WEBHOOK_URL).
                </span>
              )}
            </Detail>

            {/* Event subscriptions */}
            <Detail label="Event subscriptions">
              {data?.events?.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {data.events.map((event) => (
                    <Badge key={event} tone="info" size="sm">
                      {humanizeToken(event)}
                    </Badge>
                  ))}
                </div>
              ) : (
                <span className="text-2xs text-subtle-foreground">None</span>
              )}
            </Detail>

            {/* Delivery timeline */}
            <div className="grid gap-3 sm:grid-cols-3">
              <DeliveryStat label="Last delivery" at={data?.last_delivery_at} />
              <DeliveryStat label="Last successful" at={data?.last_success_at} tone="text-success" />
              <DeliveryStat label="Last failed" at={data?.last_failure_at} tone="text-danger" />
            </div>
            {data?.failure_reason ? (
              <div className="flex items-start gap-2 rounded-md border border-danger/25 bg-danger/[0.06] px-3 py-2">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-danger" aria-hidden />
                <p className="text-2xs leading-5 text-danger">Failure reason: {data.failure_reason}</p>
              </div>
            ) : null}

            {/* Actions */}
            <div className="flex flex-wrap gap-2 border-t border-border pt-3">
              <Button
                variant="secondary"
                size="sm"
                onClick={onTest}
                loading={test.isPending}
                loadingText="Sending…"
                disabled={!configured}
              >
                <Send />
                Test webhook
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={onRedeliver}
                loading={redeliver.isPending}
                loadingText="Redelivering…"
                disabled={!configured || !data?.last_delivery_at}
              >
                <RotateCw />
                Redeliver last
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-2xs font-semibold uppercase tracking-wide text-subtle-foreground">{label}</p>
      {children}
    </div>
  );
}

function DeliveryStat({ label, at, tone }: { label: string; at?: string | null; tone?: string }) {
  return (
    <div className="rounded-md border border-border bg-surface-2 px-3 py-2">
      <p className="text-2xs text-subtle-foreground">{label}</p>
      {at ? (
        <p className={`text-xs font-medium ${tone ?? ""}`} title={formatDateTime(at)}>
          {formatRelativeTime(at)}
        </p>
      ) : (
        <p className="text-xs text-subtle-foreground">—</p>
      )}
    </div>
  );
}
