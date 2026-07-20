"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import {
  ExternalLink,
  GitBranch,
  GitMerge,
  GitPullRequest,
  GitPullRequestDraft,
  Plug,
  User
} from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { useQuery } from "@/hooks/use-query";
import { useDataTable } from "@/hooks/use-data-table";
import { keys, listPullRequests, listRepositories } from "@/lib/api/endpoints";
import type { PullRequest, Repository } from "@/lib/api/types";
import { MetricCard } from "@/components/dashboard/stat-card";
import { DataState, isBlocked } from "@/components/data-state";
import { PageHeading, RefreshControl } from "@/components/page-heading";
import { EmptyState } from "@/components/empty-state";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { SkeletonList } from "@/components/ui/skeleton";
import { Toolbar } from "@/components/ui/toolbar";
import { formatNumber, formatRelativeTime } from "@/lib/format";

/**
 * Pull requests.
 *
 * Fetched live from the provider on each request — nothing is cached
 * server-side, so this reflects the current state of the connected
 * repositories rather than a stored snapshot.
 */
export default function PullRequestsPage() {
  const { authenticated, projectId, isLoading: workspaceLoading } = useWorkspace();
  const [repositoryFilter, setRepositoryFilter] = React.useState<string>("all");

  const repositories = useQuery<Repository[]>(
    projectId ? keys.repositories(projectId) : null,
    () => listRepositories(projectId!),
    { enabled: Boolean(projectId) }
  );

  const githubRepositories = React.useMemo(
    () => (repositories.data ?? []).filter((repository) => repository.provider === "github"),
    [repositories.data]
  );

  const selectedRepositoryId = repositoryFilter === "all" ? undefined : repositoryFilter;

  const pullRequests = useQuery<PullRequest[]>(
    projectId ? keys.pullRequests(projectId, selectedRepositoryId) : null,
    () => listPullRequests(projectId!, selectedRepositoryId),
    { enabled: Boolean(projectId) && githubRepositories.length > 0, staleTime: 60_000 }
  );

  const rows = React.useMemo(() => pullRequests.data ?? [], [pullRequests.data]);

  const table = useDataTable<PullRequest, "number" | "title" | "updated_at" | "author">({
    rows,
    getRowId: (row) => `${row.repository_id}-${row.number}`,
    searchFields: (row) => [row.title, row.author, row.head_branch, row.base_branch, String(row.number)],
    sortAccessors: {
      number: (row) => row.number,
      title: (row) => row.title,
      // Fall back to created_at — either timestamp may be null on a PR.
      updated_at: (row) => new Date(row.updated_at ?? row.created_at ?? 0).getTime(),
      author: (row) => row.author ?? ""
    },
    initialSort: { key: "updated_at", direction: "desc" },
    pageSize: 50
  });

  const drafts = rows.filter((row) => row.draft).length;
  const authors = new Set(rows.map((row) => row.author).filter(Boolean)).size;

  const blockedProps = {
    authenticated,
    projectId: workspaceLoading ? undefined : projectId,
    error: repositories.error,
    onRetry: repositories.refetch,
    entity: "repositories"
  };
  const blocked = isBlocked(blockedProps);

  if (blocked && !workspaceLoading) {
    return (
      <>
        <PageHeading
          eyebrow="Source"
          title="Pull Requests"
          description="Open pull requests across connected repositories."
        />
        <DataState {...blockedProps} />
      </>
    );
  }

  const loading = workspaceLoading || repositories.isLoading;

  return (
    <>
      <PageHeading
        eyebrow="Source"
        title="Pull Requests"
        description="Open pull requests across the GitHub repositories attached to this project, read live from the provider."
        meta={
          rows.length > 0 ? (
            <span className="text-2xs text-subtle-foreground">
              {formatNumber(rows.length)} open across {formatNumber(githubRepositories.length)}{" "}
              {githubRepositories.length === 1 ? "repository" : "repositories"}
            </span>
          ) : null
        }
        action={
          githubRepositories.length > 0 ? (
            <RefreshControl
              updatedAt={pullRequests.updatedAt}
              isValidating={pullRequests.isValidating}
              onRefresh={pullRequests.refetch}
            />
          ) : null
        }
      />

      {loading ? (
        <SkeletonList rows={4} />
      ) : githubRepositories.length === 0 ? (
        <EmptyState
          kind="integration"
          icon={GitPullRequest}
          title="No GitHub repository attached"
          description="Pull requests are read from GitHub through an attached repository. Connect GitHub and attach a repository to this project to see open PRs here."
          action={
            <Link
              href={"/integrations" as Route}
              className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-3.5 text-sm font-medium text-primary-foreground transition hover:bg-primary/90"
            >
              <Plug className="size-4" />
              Connect GitHub
            </Link>
          }
        />
      ) : pullRequests.error ? (
        <DataState
          authenticated={authenticated}
          projectId={projectId}
          error={pullRequests.error}
          onRetry={pullRequests.refetch}
          entity="pull requests"
        />
      ) : pullRequests.isLoading ? (
        <SkeletonList rows={5} />
      ) : rows.length === 0 ? (
        <EmptyState
          kind="empty"
          icon={GitMerge}
          title="No open pull requests"
          description="Every attached repository is clear. New pull requests appear here as soon as they are opened."
        />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <MetricCard
              label="Open pull requests"
              value={formatNumber(rows.length)}
              icon={GitPullRequest}
              tone="success"
            />
            <MetricCard
              label="Drafts"
              value={formatNumber(drafts)}
              icon={GitPullRequestDraft}
              tone="neutral"
              detail={
                rows.length > 0 ? `${((drafts / rows.length) * 100).toFixed(0)}% of open PRs` : undefined
              }
            />
            <MetricCard
              label="Contributors"
              value={formatNumber(authors)}
              icon={User}
              tone="info"
              detail="Distinct PR authors"
            />
          </div>

          <Toolbar
            search={table.search}
            onSearchChange={table.setSearch}
            searchPlaceholder="Search title, author or branch…"
            onReset={table.resetFilters}
            hasActiveFilters={table.hasActiveFilters}
          >
            {githubRepositories.length > 1 ? (
              <Select
                value={repositoryFilter}
                onChange={(event) => setRepositoryFilter(event.target.value)}
                aria-label="Filter by repository"
                className="h-9 min-w-52 text-xs"
              >
                <option value="all">All repositories</option>
                {githubRepositories.map((repository) => (
                  <option key={repository.id} value={repository.id}>
                    {repository.url.replace(/^https?:\/\/(www\.)?github\.com\//, "")}
                  </option>
                ))}
              </Select>
            ) : null}
          </Toolbar>

          {table.rows.length === 0 ? (
            <EmptyState
              kind="search"
              title="No pull requests match"
              description="Try a different title, author or branch."
              action={
                <Button variant="secondary" size="sm" onClick={table.resetFilters}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <Card className="overflow-hidden">
              <ul className="divide-y divide-border">
                {table.rows.map((pullRequest) => (
                  <li key={`${pullRequest.repository_id}-${pullRequest.number}`}>
                    <a
                      href={pullRequest.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-start gap-3 p-4 transition hover:bg-surface-2"
                    >
                      <span
                        className={`mt-0.5 shrink-0 ${
                          pullRequest.draft ? "text-muted-foreground" : "text-success"
                        }`}
                      >
                        {pullRequest.draft ? (
                          <GitPullRequestDraft className="size-4" aria-hidden />
                        ) : (
                          <GitPullRequest className="size-4" aria-hidden />
                        )}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium leading-5">{pullRequest.title}</span>
                          {pullRequest.draft ? (
                            <Badge tone="neutral" size="sm">
                              Draft
                            </Badge>
                          ) : null}
                        </div>

                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-subtle-foreground">
                          <span className="font-mono">#{pullRequest.number}</span>
                          <span className="truncate">
                            {pullRequest.repository_url.replace(/^https?:\/\/(www\.)?github\.com\//, "")}
                          </span>
                          {pullRequest.head_branch && pullRequest.base_branch ? (
                            <span className="inline-flex items-center gap-1">
                              <GitBranch className="size-2.5" aria-hidden />
                              <code className="font-mono">{pullRequest.head_branch}</code>
                              <span aria-hidden>→</span>
                              <code className="font-mono">{pullRequest.base_branch}</code>
                            </span>
                          ) : null}
                          {pullRequest.updated_at || pullRequest.created_at ? (
                            <span>
                              Updated {formatRelativeTime(pullRequest.updated_at ?? pullRequest.created_at)}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      {pullRequest.author ? (
                        <span className="hidden shrink-0 items-center gap-2 sm:flex">
                          <Avatar name={pullRequest.author} size="sm" />
                          <span className="text-2xs text-muted-foreground">{pullRequest.author}</span>
                        </span>
                      ) : null}

                      <ExternalLink className="mt-0.5 size-3.5 shrink-0 text-subtle-foreground" aria-hidden />
                    </a>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
