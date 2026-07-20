"use client";

import * as React from "react";
import { Suspense } from "react";
import Link from "next/link";
import type { Route } from "next";
import { useSearchParams } from "next/navigation";
import {
  Activity,
  CheckCircle2,
  ExternalLink,
  FileSearch,
  Github,
  GitBranch,
  GitFork,
  Info,
  Link2,
  Lock,
  Plug,
  RefreshCw,
  Trash2,
  Webhook
} from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { invalidate, useMutation, useQuery } from "@/hooks/use-query";
import {
  attachGithubRepository,
  attachGitlabRepository,
  authorizeGithub,
  authorizeGitlab,
  createGithubAppInstallationUrl,
  detachRepository,
  getGithubAppStatus,
  keys,
  listGithubRepositories,
  listGitlabRepositories,
  listIntegrations,
  listRepositories
} from "@/lib/api/endpoints";
import { errorMessage } from "@/lib/api/client";
import type {
  GitHubAppStatus,
  GitRepositoryOption,
  Integration,
  Repository
} from "@/lib/api/types";
import { DataState, isBlocked } from "@/components/data-state";
import { PageHeading } from "@/components/page-heading";
import { EmptyState, ErrorBanner } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Select } from "@/components/ui/input";
import { SkeletonList } from "@/components/ui/skeleton";
import { Tooltip } from "@/components/ui/tooltip";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { formatDateTime, formatNumber, formatRelativeTime } from "@/lib/format";

export default function IntegrationsPage() {
  return (
    <Suspense fallback={<SkeletonList rows={3} />}>
      <IntegrationsContent />
    </Suspense>
  );
}

/**
 * Integrations.
 *
 * The API can connect providers but exposes no disconnect or update route for
 * `integrations`, so this screen offers reconnect (which re-runs OAuth) and is
 * explicit that removing a connection is not yet possible through the product.
 */
function IntegrationsContent() {
  const searchParams = useSearchParams();
  const { authenticated, projectId, project, canAdmin, isLoading: workspaceLoading } = useWorkspace();
  const toast = useToast();

  const integrations = useQuery<Integration[]>(keys.integrations(), listIntegrations, {
    enabled: authenticated
  });
  const appStatus = useQuery<GitHubAppStatus>(keys.githubAppStatus(), getGithubAppStatus, {
    enabled: authenticated
  });

  const github = React.useMemo(
    () => integrations.data?.find((item) => item.provider === "github" && item.enabled) ?? null,
    [integrations.data]
  );
  const gitlab = React.useMemo(
    () => integrations.data?.find((item) => item.provider === "gitlab" && item.enabled) ?? null,
    [integrations.data]
  );

  const githubReady = Boolean(github) || Boolean(appStatus.data?.installed);

  const githubRepos = useQuery<GitRepositoryOption[]>(
    keys.githubRepositories(),
    listGithubRepositories,
    { enabled: authenticated && githubReady, staleTime: 120_000 }
  );
  const gitlabRepos = useQuery<GitRepositoryOption[]>(
    keys.gitlabRepositories(),
    listGitlabRepositories,
    { enabled: authenticated && Boolean(gitlab), staleTime: 120_000 }
  );

  const repositories = useQuery<Repository[]>(
    projectId ? keys.repositories(projectId) : null,
    () => listRepositories(projectId!),
    { enabled: Boolean(projectId) }
  );

  // Surface the result of the provider redirect back into the UI.
  React.useEffect(() => {
    const githubResult = searchParams.get("github");
    const gitlabResult = searchParams.get("gitlab");
    const message = searchParams.get("message");

    if (githubResult === "connected") toast.success("GitHub connected", "Select a repository to attach it to a project.");
    if (githubResult === "app-connected") toast.success("GitHub App installed", "Only the repositories you selected are accessible.");
    if (gitlabResult === "connected") toast.success("GitLab connected", "Select a project to attach it.");
    if (githubResult === "error" || gitlabResult === "error") {
      toast.error("Connection was not completed", message ?? undefined);
    }
    // Toast helpers are stable; re-running on every render would spam duplicates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const startGithubApp = useMutation(createGithubAppInstallationUrl);
  const startGithubOauth = useMutation(authorizeGithub);
  const startGitlabOauth = useMutation(authorizeGitlab);

  async function installApp() {
    const result = await startGithubApp.mutate();
    if (result) window.location.assign(result.installation_url);
  }
  async function connectGithub() {
    const result = await startGithubOauth.mutate();
    if (result) window.location.assign(result.authorization_url);
  }
  async function connectGitlab() {
    const result = await startGitlabOauth.mutate();
    if (result) window.location.assign(result.authorization_url);
  }

  const blockedProps = {
    authenticated,
    error: integrations.error,
    onRetry: integrations.refetch,
    entity: "integrations"
  };
  const blocked = isBlocked(blockedProps);

  if (blocked && !workspaceLoading) {
    return (
      <>
        <PageHeading eyebrow="Automate" title="Integrations" description="Connect source providers." />
        <DataState {...blockedProps} />
      </>
    );
  }

  const loading = workspaceLoading || integrations.isLoading || appStatus.isLoading;
  const connectedCount = (githubReady ? 1 : 0) + (gitlab ? 1 : 0);

  return (
    <>
      <PageHeading
        eyebrow="Automate"
        title="Integrations"
        description="Connect source control so QAutoAI can read repositories, receive events and analyse branches."
        meta={
          <span className="text-2xs text-subtle-foreground">
            {connectedCount} of 2 providers connected
          </span>
        }
        action={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void integrations.refetch();
              void appStatus.refetch();
            }}
            disabled={integrations.isValidating}
          >
            <RefreshCw className={cn(integrations.isValidating && "animate-spin")} />
            Refresh
          </Button>
        }
      />

      {loading ? (
        <SkeletonList rows={3} />
      ) : (
        <div className="space-y-4">
          {!canAdmin ? (
            <div className="flex items-start gap-2.5 rounded-lg border border-info/25 bg-info/[0.07] p-3.5">
              <Lock className="mt-0.5 size-4 shrink-0 text-info" aria-hidden />
              <p className="text-xs leading-5 text-muted-foreground">
                Connecting providers requires the admin or manager role. You can view connection status
                and attached repositories, but the connect actions are disabled.
              </p>
            </div>
          ) : null}

          {/* Provider cards */}
          <div className="grid gap-4 lg:grid-cols-2">
            <ProviderCard
              name="GitHub"
              icon={Github}
              description="Read repository trees, branches, commits and pull requests. The App also delivers signed webhook events."
              connected={githubReady}
              statusLabel={
                appStatus.data?.installed
                  ? "App installed"
                  : github
                    ? "OAuth connected"
                    : "Not connected"
              }
              account={appStatus.data?.account_login ?? (github?.config.account_login as string | undefined)}
              connectedAt={github?.created_at}
              error={startGithubApp.error ?? startGithubOauth.error}
              health={
                appStatus.data?.installed ? (
                  <dl className="grid grid-cols-2 gap-3">
                    <HealthStat
                      label="Webhook events"
                      value={formatNumber(appStatus.data.webhook_events_received)}
                      icon={Webhook}
                    />
                    <HealthStat
                      label="Last event"
                      value={
                        appStatus.data.latest_webhook_at
                          ? formatRelativeTime(appStatus.data.latest_webhook_at)
                          : "None yet"
                      }
                      hint={appStatus.data.latest_webhook_event ?? undefined}
                      icon={Activity}
                    />
                  </dl>
                ) : null
              }
              actions={
                <>
                  {!appStatus.data?.installed ? (
                    <Tooltip
                      content={
                        appStatus.data?.configured
                          ? ""
                          : "The GitHub App server credentials are not configured on this deployment."
                      }
                    >
                      <Button
                        onClick={installApp}
                        loading={startGithubApp.isPending}
                        disabled={!canAdmin || !appStatus.data?.configured}
                      >
                        <Github />
                        Install GitHub App
                      </Button>
                    </Tooltip>
                  ) : null}
                  <Button
                    variant={appStatus.data?.installed ? "ghost" : "secondary"}
                    onClick={connectGithub}
                    loading={startGithubOauth.isPending}
                    disabled={!canAdmin}
                  >
                    <Link2 />
                    {github ? "Reconnect OAuth" : "Connect with OAuth"}
                  </Button>
                </>
              }
              footnote={
                appStatus.data && !appStatus.data.configured
                  ? "A QAutoAI administrator must configure the GitHub App credentials before installation is available. OAuth remains usable."
                  : undefined
              }
            />

            <ProviderCard
              name="GitLab"
              icon={GitFork}
              description="Connect a GitLab account to attach projects and receive push and merge-request webhooks."
              connected={Boolean(gitlab)}
              statusLabel={gitlab ? "Connected" : "Not connected"}
              account={gitlab?.config.account_login as string | undefined}
              connectedAt={gitlab?.created_at}
              error={startGitlabOauth.error}
              actions={
                <Button
                  variant={gitlab ? "ghost" : "secondary"}
                  onClick={connectGitlab}
                  loading={startGitlabOauth.isPending}
                  disabled={!canAdmin}
                >
                  <Link2 />
                  {gitlab ? "Reconnect" : "Connect GitLab"}
                </Button>
              }
              footnote="Attaching a GitLab project registers a webhook, which requires QAUTOAI_GITLAB_WEBHOOK_URL to be set on the server."
            />
          </div>

          {/* Attach a repository */}
          <AttachRepositoryCard
            projectName={project?.name}
            projectId={projectId}
            githubRepos={githubRepos.data ?? []}
            gitlabRepos={gitlabRepos.data ?? []}
            githubReady={githubReady}
            gitlabReady={Boolean(gitlab)}
            loadingRepos={githubRepos.isLoading || gitlabRepos.isLoading}
            reposError={githubRepos.error}
          />

          {/* Attached repositories */}
          <AttachedRepositories
            projectId={projectId}
            projectName={project?.name}
            repositories={repositories.data ?? []}
            loading={repositories.isLoading}
          />

          {/*
            The API has no DELETE or PATCH for /integrations, so there is no
            honest way to offer a disconnect button here.
          */}
          <div className="flex items-start gap-2.5 rounded-lg border border-border bg-surface-2 p-3.5">
            <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            <div>
              <p className="text-xs font-medium">Removing a connection</p>
              <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                Disconnecting a provider is not yet exposed by the API — there is no delete route for
                integrations. Revoke access from the provider side (GitHub → Settings → Applications, or
                GitLab → Authorized applications) to cut off access immediately.
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function ProviderCard({
  name,
  icon: Icon,
  description,
  connected,
  statusLabel,
  account,
  connectedAt,
  actions,
  health,
  error,
  footnote
}: {
  name: string;
  icon: React.ElementType;
  description: string;
  connected: boolean;
  statusLabel: string;
  account?: string | null;
  connectedAt?: string;
  actions: React.ReactNode;
  health?: React.ReactNode;
  error?: { message: string } | null;
  footnote?: string;
}) {
  return (
    <Card className="flex flex-col">
      <CardHeader
        action={
          <Badge tone={connected ? "success" : "neutral"} size="pill">
            {connected ? <CheckCircle2 className="size-3" /> : <Plug className="size-3" />}
            {statusLabel}
          </Badge>
        }
      >
        <div className="flex items-center gap-2.5">
          <span
            className={cn(
              "grid size-8 shrink-0 place-items-center rounded-md",
              connected ? "bg-success/10 text-success" : "bg-surface-3 text-muted-foreground"
            )}
          >
            <Icon className="size-4" aria-hidden />
          </span>
          <div>
            <CardTitle>{name}</CardTitle>
            {account ? (
              <CardDescription>
                Connected as <span className="font-medium text-foreground">{account}</span>
              </CardDescription>
            ) : null}
          </div>
        </div>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col gap-4">
        <p className="text-xs leading-5 text-muted-foreground">{description}</p>

        {health}

        {connectedAt ? (
          <p className="text-2xs text-subtle-foreground">Connected {formatDateTime(connectedAt)}</p>
        ) : null}

        {error ? <ErrorBanner title="Could not start the connection" description={errorMessage(error)} /> : null}

        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">{actions}</div>

        {footnote ? (
          <p className="border-t border-border pt-3 text-2xs leading-4 text-subtle-foreground">{footnote}</p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function HealthStat({
  label,
  value,
  hint,
  icon: Icon
}: {
  label: string;
  value: string;
  hint?: string;
  icon: React.ElementType;
}) {
  return (
    <div className="rounded-md border border-border bg-surface-2 p-2.5">
      <dt className="flex items-center gap-1.5 text-2xs text-subtle-foreground">
        <Icon className="size-3" aria-hidden />
        {label}
      </dt>
      <dd className="mt-1 text-sm font-semibold tabular">{value}</dd>
      {hint ? <dd className="truncate text-2xs text-subtle-foreground">{hint}</dd> : null}
    </div>
  );
}

function AttachRepositoryCard({
  projectId,
  projectName,
  githubRepos,
  gitlabRepos,
  githubReady,
  gitlabReady,
  loadingRepos,
  reposError
}: {
  projectId: string | null;
  projectName?: string;
  githubRepos: GitRepositoryOption[];
  gitlabRepos: GitRepositoryOption[];
  githubReady: boolean;
  gitlabReady: boolean;
  loadingRepos: boolean;
  reposError?: { message: string } | null;
}) {
  const toast = useToast();
  const [provider, setProvider] = React.useState<"github" | "gitlab">("github");
  const [fullName, setFullName] = React.useState("");

  const options = provider === "github" ? githubRepos : gitlabRepos;

  // Reset the selection whenever the option list changes underneath it.
  React.useEffect(() => {
    setFullName((current) =>
      options.some((option) => option.full_name === current) ? current : (options[0]?.full_name ?? "")
    );
  }, [options]);

  const attach = useMutation(async () => {
    if (!projectId) throw new Error("Select a project first.");
    const body = { provider, full_name: fullName };
    return provider === "github"
      ? attachGithubRepository(projectId, body)
      : attachGitlabRepository(projectId, body);
  });

  async function onAttach() {
    const result = await attach.mutate();
    if (!result || !projectId) return;
    invalidate(keys.repositories(projectId));
    toast.success(`${fullName} attached`, `Now available to ${projectName ?? "this project"}.`);
  }

  if (!githubReady && !gitlabReady) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Attach a repository</CardTitle>
          <CardDescription>Connect a provider above to list repositories.</CardDescription>
        </CardHeader>
        <CardContent>
          <EmptyState
            bordered={false}
            compact
            kind="integration"
            title="No provider connected"
            description="Once GitHub or GitLab is connected, the repositories you granted access to appear here."
          />
        </CardContent>
      </Card>
    );
  }

  if (!projectId) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Attach a repository</CardTitle>
        </CardHeader>
        <CardContent>
          <EmptyState
            bordered={false}
            compact
            kind="empty"
            title="No project selected"
            description="Repositories attach to a specific project. Create one first."
            action={
              <Link
                href={"/projects" as Route}
                className="inline-flex h-8 items-center gap-2 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground transition hover:bg-primary/90"
              >
                Create a project
              </Link>
            }
          />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Attach a repository</CardTitle>
        <CardDescription>
          Attaching links a repository to {projectName ?? "the active project"} for analysis and pull
          request tracking.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-3 md:grid-cols-[10rem_minmax(0,1fr)_auto] md:items-end">
          <Field label="Provider" htmlFor="attach-provider">
            <Select
              id="attach-provider"
              value={provider}
              onChange={(event) => setProvider(event.target.value as "github" | "gitlab")}
            >
              <option value="github" disabled={!githubReady}>
                GitHub
              </option>
              <option value="gitlab" disabled={!gitlabReady}>
                GitLab
              </option>
            </Select>
          </Field>

          <Field label="Repository" htmlFor="attach-repo">
            <Select
              id="attach-repo"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              disabled={loadingRepos || options.length === 0}
            >
              {options.length === 0 ? (
                <option value="">
                  {loadingRepos ? "Loading repositories…" : "No accessible repositories"}
                </option>
              ) : (
                options.map((option) => (
                  <option key={option.id} value={option.full_name}>
                    {option.full_name}
                    {option.private ? " (private)" : ""}
                  </option>
                ))
              )}
            </Select>
          </Field>

          <Button onClick={onAttach} loading={attach.isPending} disabled={!fullName}>
            <GitFork />
            Attach
          </Button>
        </div>

        {reposError ? (
          <ErrorBanner
            title="Could not list repositories"
            description={errorMessage(reposError)}
          />
        ) : null}
        {attach.error ? (
          <ErrorBanner title="Could not attach repository" description={errorMessage(attach.error)} />
        ) : null}

        {options.length === 0 && !loadingRepos ? (
          <p className="text-2xs text-subtle-foreground">
            No repositories were returned. If you installed the GitHub App, confirm the repositories you
            granted it access to.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function AttachedRepositories({
  projectId,
  projectName,
  repositories,
  loading
}: {
  projectId: string | null;
  projectName?: string;
  repositories: Repository[];
  loading: boolean;
}) {
  const toast = useToast();
  const [detaching, setDetaching] = React.useState<string | null>(null);
  const detach = useMutation(detachRepository);

  async function onDetach(repository: Repository) {
    if (!projectId) return;
    setDetaching(repository.id);
    const result = await detach.mutate(projectId, repository.id);
    setDetaching(null);
    // `mutate` resolves to null on failure; `detach.error` would still be stale here.
    if (!result) return;
    invalidate(keys.repositories(projectId));
    toast.success("Repository detached", "The remote repository itself was not modified.");
  }

  return (
    <Card className="overflow-hidden">
      <CardHeader
        action={
          <Badge tone="neutral" size="sm">
            {formatNumber(repositories.length)}
          </Badge>
        }
      >
        <CardTitle>Attached repositories</CardTitle>
        <CardDescription>
          Repositories linked to {projectName ?? "the active project"}.
        </CardDescription>
      </CardHeader>

      {loading ? (
        <div className="p-4">
          <SkeletonList rows={2} />
        </div>
      ) : !projectId ? (
        <p className="px-4 py-8 text-center text-xs text-muted-foreground">
          Select a project to see its repositories.
        </p>
      ) : repositories.length === 0 ? (
        <EmptyState
          bordered={false}
          compact
          kind="empty"
          icon={GitBranch}
          title="No repositories attached"
          description="Attach one above to enable repository analysis and pull request tracking for this project."
        />
      ) : (
        <ul className="divide-y divide-border">
          {repositories.map((repository) => (
            <li key={repository.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1">
                <a
                  href={repository.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm font-medium transition hover:text-primary"
                >
                  <span className="break-all">
                    {repository.url.replace(/^https?:\/\/(www\.)?(github|gitlab)\.com\//, "")}
                  </span>
                  <ExternalLink className="size-3 shrink-0" aria-hidden />
                </a>
                <p className="mt-0.5 flex items-center gap-2 text-2xs text-subtle-foreground">
                  <GitBranch className="size-3" aria-hidden />
                  {repository.default_branch}
                  <span aria-hidden>·</span>
                  Attached {formatRelativeTime(repository.created_at)}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <Badge tone={repository.provider === "github" ? "info" : "warning"} size="sm">
                  {repository.provider}
                </Badge>
                <Link
                  href={"/repository-analysis" as Route}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface-2 px-2.5 text-xs font-medium transition hover:bg-surface-3"
                >
                  <FileSearch className="size-3.5" />
                  Analyse
                </Link>
                <Button
                  variant="danger-ghost"
                  size="sm"
                  onClick={() => onDetach(repository)}
                  loading={detaching === repository.id}
                >
                  <Trash2 />
                  Detach
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
