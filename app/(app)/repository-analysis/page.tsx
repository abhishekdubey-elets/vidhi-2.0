"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import {
  Boxes,
  Code2,
  FileCode2,
  FlaskConical,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  Layers,
  Play,
  Plug,
  Route as RouteIcon,
  ShieldCheck,
  TriangleAlert
} from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { invalidate, useMutation, useQuery } from "@/hooks/use-query";
import {
  getRepositoryAnalysis,
  keys,
  listRepositories,
  listRepositoryBranches,
  runRepositoryAnalysis
} from "@/lib/api/endpoints";
import { errorMessage } from "@/lib/api/client";
import type {
  AIAnalysis,
  GitBranch as GitBranchType,
  Repository,
  RepositoryAnalysisOutput,
  RepositoryAnalysisSummary
} from "@/lib/api/types";
import { DistributionBarChart } from "@/components/charts/lazy";
import { WebhookPanel } from "@/components/repository/webhook-panel";
import { MetricCard } from "@/components/dashboard/stat-card";
import { DataState, isBlocked } from "@/components/data-state";
import { PageHeading } from "@/components/page-heading";
import { EmptyState, ErrorBanner } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox, Field, SearchInput, Select } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { SkeletonList, SkeletonMetricGrid } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { formatDateTime, formatNumber, formatRelativeTime, formatSha, humanizeToken } from "@/lib/format";

const REPOSITORY_STORAGE_KEY = "qautoai.repositoryAnalysisId";

/**
 * Repository analysis.
 *
 * The backend performs deterministic static analysis — regex and path
 * heuristics over the fetched file tree — and stores the result in the
 * `ai_analysis` table. The UI says so rather than implying an LLM read the code.
 */
export default function RepositoryAnalysisPage() {
  const { authenticated, projectId, isLoading: workspaceLoading } = useWorkspace();
  const toast = useToast();

  const [repositoryId, setRepositoryId] = React.useState<string>("");
  const [branch, setBranch] = React.useState<string>("");
  const [generateTests, setGenerateTests] = React.useState(true);
  const [routeQuery, setRouteQuery] = React.useState("");

  const repositories = useQuery<Repository[]>(
    projectId ? keys.repositories(projectId) : null,
    () => listRepositories(projectId!),
    { enabled: Boolean(projectId) }
  );

  // Only GitHub repositories support branch listing and analysis server-side.
  const githubRepositories = React.useMemo(
    () => (repositories.data ?? []).filter((repository) => repository.provider === "github"),
    [repositories.data]
  );

  // Restore the last-inspected repository, falling back to the first attached one.
  React.useEffect(() => {
    if (githubRepositories.length === 0) {
      setRepositoryId("");
      return;
    }
    const stored = typeof window !== "undefined" ? localStorage.getItem(REPOSITORY_STORAGE_KEY) : null;
    const match = githubRepositories.find((repository) => repository.id === stored);
    setRepositoryId((current) =>
      githubRepositories.some((repository) => repository.id === current)
        ? current
        : (match ?? githubRepositories[0]).id
    );
  }, [githubRepositories]);

  const repository = githubRepositories.find((candidate) => candidate.id === repositoryId) ?? null;

  const branches = useQuery<GitBranchType[]>(
    projectId && repositoryId ? keys.branches(projectId, repositoryId) : null,
    () => listRepositoryBranches(projectId!, repositoryId),
    { enabled: Boolean(projectId && repositoryId), staleTime: 120_000 }
  );

  const analysis = useQuery<RepositoryAnalysisSummary>(
    projectId && repositoryId ? keys.repositoryAnalysis(projectId, repositoryId) : null,
    () => getRepositoryAnalysis(projectId!, repositoryId),
    { enabled: Boolean(projectId && repositoryId) }
  );

  // Prefer the repository's default branch when it exists on the remote.
  React.useEffect(() => {
    if (!repository) return;
    const available = branches.data ?? [];
    if (available.length === 0) {
      setBranch(repository.default_branch);
      return;
    }
    setBranch((current) => {
      if (available.some((item) => item.name === current)) return current;
      if (available.some((item) => item.name === repository.default_branch)) return repository.default_branch;
      return available[0].name;
    });
  }, [repository, branches.data]);

  const runAnalysis = useMutation(() =>
    runRepositoryAnalysis(projectId!, repositoryId, { branch, generate_test_cases: generateTests })
  );

  async function onAnalyze() {
    if (!projectId || !repositoryId || !branch) return;
    const result = await runAnalysis.mutate();
    if (!result) return;

    invalidate(keys.repositoryAnalysis(projectId, repositoryId));
    invalidate(keys.testCases(projectId));
    invalidate(keys.dashboard(projectId));

    toast.success(
      "Repository indexed",
      generateTests
        ? `${result.created_test_cases.length} draft test ${result.created_test_cases.length === 1 ? "case" : "cases"} created from detected routes and endpoints.`
        : "Structure recorded without generating test cases."
    );
  }

  const record: AIAnalysis | null = analysis.data?.analysis ?? null;
  const output = (record?.output ?? {}) as RepositoryAnalysisOutput;
  const counts = output.counts;

  const filteredRoutes = React.useMemo(() => {
    const routes = output.routes ?? [];
    const needle = routeQuery.trim().toLowerCase();
    if (!needle) return routes;
    return routes.filter((route) => route.toLowerCase().includes(needle));
  }, [output.routes, routeQuery]);

  const filteredEndpoints = React.useMemo(() => {
    const endpoints = output.api_endpoints ?? [];
    const needle = routeQuery.trim().toLowerCase();
    if (!needle) return endpoints;
    return endpoints.filter(
      (endpoint) =>
        endpoint.path.toLowerCase().includes(needle) || endpoint.method.toLowerCase().includes(needle)
    );
  }, [output.api_endpoints, routeQuery]);

  const methodSplit = React.useMemo(() => {
    const counter = new Map<string, number>();
    (output.api_endpoints ?? []).forEach((endpoint) => {
      const key = endpoint.method.toUpperCase();
      counter.set(key, (counter.get(key) ?? 0) + 1);
    });
    return Array.from(counter.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((left, right) => right.value - left.value);
  }, [output.api_endpoints]);

  /*
   * Testable surface = routes + API endpoints. Comparing detected test files
   * against it gives a coarse but honest ratio, explicitly labelled as such —
   * the analyzer counts files, not assertions, so this is not line coverage.
   */
  const testableSurface = (counts?.routes_detected ?? 0) + (counts?.api_endpoints_detected ?? 0);
  const testRatio =
    testableSurface > 0
      ? Math.min(100, ((counts?.existing_tests_detected ?? 0) / testableSurface) * 100)
      : null;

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
        <PageHeading eyebrow="Source" title="Repository analysis" description="Index a connected repository." />
        <DataState {...blockedProps} />
      </>
    );
  }

  const loading = workspaceLoading || repositories.isLoading;

  return (
    <>
      <PageHeading
        eyebrow="Source"
        title="Repository analysis"
        description="Index a connected GitHub branch to detect routes, components, API endpoints and existing test coverage."
        meta={
          record ? (
            <>
              <Badge tone="success" size="sm">
                <ShieldCheck className="size-3" />
                Indexed
              </Badge>
              <span className="text-2xs text-subtle-foreground">
                Last analysed {formatRelativeTime(record.created_at)}
                {output.repository?.branch ? ` on ${output.repository.branch}` : ""}
              </span>
            </>
          ) : null
        }
      />

      {loading ? (
        <SkeletonList rows={3} />
      ) : githubRepositories.length === 0 ? (
        <EmptyState
          kind="integration"
          icon={Code2}
          title="No GitHub repository attached"
          description="Repository analysis reads the source tree through the GitHub API. Connect GitHub and attach a repository to this project to start indexing."
          action={
            <Link
              href={"/integrations" as Route}
              className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-3.5 text-sm font-medium text-primary-foreground transition hover:bg-primary/90"
            >
              <Plug className="size-4" />
              Connect GitHub
            </Link>
          }
          hint={
            (repositories.data?.length ?? 0) > 0 ? (
              <span>
                {repositories.data?.length} non-GitHub{" "}
                {repositories.data?.length === 1 ? "repository is" : "repositories are"} attached. Only
                GitHub repositories can be analysed.
              </span>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          {/* Controls */}
          <Card>
            <CardContent className="space-y-3">
              <div className="grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] lg:items-end">
                <Field label="Repository" htmlFor="repo-select">
                  <Select
                    id="repo-select"
                    value={repositoryId}
                    onChange={(event) => {
                      setRepositoryId(event.target.value);
                      localStorage.setItem(REPOSITORY_STORAGE_KEY, event.target.value);
                    }}
                  >
                    {githubRepositories.map((candidate) => (
                      <option key={candidate.id} value={candidate.id}>
                        {candidate.url.replace(/^https?:\/\/(www\.)?github\.com\//, "")}
                      </option>
                    ))}
                  </Select>
                </Field>

                <Field
                  label="Branch"
                  htmlFor="branch-select"
                  hint={branches.error ? "Branches could not be loaded from GitHub." : undefined}
                >
                  <Select
                    id="branch-select"
                    value={branch}
                    onChange={(event) => setBranch(event.target.value)}
                    disabled={branches.isLoading}
                  >
                    {(branches.data ?? []).length === 0 ? (
                      <option value={repository?.default_branch ?? ""}>
                        {repository?.default_branch ?? "default"}
                      </option>
                    ) : (
                      (branches.data ?? []).map((item) => (
                        <option key={item.name} value={item.name}>
                          {item.name}
                          {item.protected ? " (protected)" : ""}
                        </option>
                      ))
                    )}
                  </Select>
                </Field>

                <Button
                  onClick={onAnalyze}
                  loading={runAnalysis.isPending}
                  loadingText="Indexing…"
                  disabled={!repositoryId || !branch}
                >
                  <GitBranch />
                  Index branch
                </Button>
              </div>

              <Checkbox
                checked={generateTests}
                onChange={(event) => setGenerateTests(event.target.checked)}
                label="Create deduplicated draft test cases from detected routes and API endpoints"
              />

              {runAnalysis.error ? (
                <ErrorBanner title="Analysis failed" description={errorMessage(runAnalysis.error)} />
              ) : null}
              {runAnalysis.isPending ? (
                <div className="rounded-lg border border-border bg-surface-2 p-3">
                  <p className="text-xs font-medium">Indexing {branch}…</p>
                  <p className="mt-0.5 text-2xs text-subtle-foreground">
                    Fetching the file tree and scanning up to 40 source files through the GitHub API.
                  </p>
                  <Progress value={null} className="mt-2.5" size="sm" label="Indexing repository" />
                </div>
              ) : null}
            </CardContent>
          </Card>

          {repository ? (
            <WebhookPanel projectId={projectId!} repositoryId={repository.id} provider={repository.provider} />
          ) : null}

          {analysis.isLoading ? (
            <SkeletonMetricGrid count={4} />
          ) : !record ? (
            <EmptyState
              kind="empty"
              icon={Layers}
              title="This branch has not been indexed"
              description="Run an analysis to record the branch's routes, components, API endpoints and existing test files. Results are persisted so you can compare branches over time."
              action={
                <Button onClick={onAnalyze} loading={runAnalysis.isPending} disabled={!branch}>
                  <GitBranch />
                  Index {branch || "branch"}
                </Button>
              }
            />
          ) : (
            <>
              {/* Summary */}
              <Card>
                <CardHeader
                  action={
                    <div className="text-right">
                      <p className="text-2xs text-subtle-foreground">Indexed</p>
                      <p className="text-xs font-medium">{formatDateTime(record.created_at)}</p>
                    </div>
                  }
                >
                  <CardTitle>{output.repository?.full_name ?? "Repository analysis"}</CardTitle>
                  <CardDescription>
                    {output.summary ?? "Static analysis completed for this branch."}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {output.repository?.branch ? (
                      <Badge tone="info" size="pill">
                        <GitBranch className="size-3" />
                        {output.repository.branch}
                      </Badge>
                    ) : null}
                    {(output.test_frameworks ?? []).map((framework) => (
                      <Badge key={framework} tone="primary" size="pill">
                        <FlaskConical className="size-3" />
                        {framework}
                      </Badge>
                    ))}
                    {(output.test_frameworks ?? []).length === 0 ? (
                      <Badge tone="neutral" size="pill">
                        No test framework detected
                      </Badge>
                    ) : null}
                  </div>

                  {output.tree_truncated ? (
                    <div className="flex items-start gap-2.5 rounded-md border border-warning/25 bg-warning/[0.07] p-3">
                      <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden />
                      <p className="text-xs leading-5 text-muted-foreground">
                        GitHub truncated the file tree for this repository, so these counts cover only the
                        files the API returned. Larger repositories may be under-reported.
                      </p>
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              {/* Counts */}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <MetricCard
                  label="Routes detected"
                  value={formatNumber(counts?.routes_detected ?? 0)}
                  icon={RouteIcon}
                  tone="primary"
                  detail={`${formatNumber(counts?.files_indexed ?? 0)} files indexed`}
                />
                <MetricCard
                  label="API endpoints"
                  value={formatNumber(counts?.api_endpoints_detected ?? 0)}
                  icon={Plug}
                  tone="info"
                  detail={methodSplit.map((entry) => entry.name).slice(0, 4).join(", ") || "None found"}
                />
                <MetricCard
                  label="Components"
                  value={formatNumber(counts?.components_detected ?? 0)}
                  icon={Boxes}
                  tone="warning"
                />
                <MetricCard
                  label="Existing tests"
                  value={formatNumber(counts?.existing_tests_detected ?? 0)}
                  icon={FlaskConical}
                  tone={counts?.existing_tests_detected ? "success" : "danger"}
                  detail={
                    testRatio !== null
                      ? `${testRatio.toFixed(0)}% of testable surface`
                      : "No testable surface detected"
                  }
                  hint="Ratio of detected test files to routes plus API endpoints. This counts files, not assertions — it is not line coverage."
                />
              </div>

              <Tabs defaultValue="routes">
                <TabsList>
                  <TabsTrigger value="routes" count={output.routes?.length ?? 0}>
                    <RouteIcon />
                    Routes
                  </TabsTrigger>
                  <TabsTrigger value="endpoints" count={output.api_endpoints?.length ?? 0}>
                    <Plug />
                    API endpoints
                  </TabsTrigger>
                  <TabsTrigger value="components" count={output.components?.length ?? 0}>
                    <Boxes />
                    Components
                  </TabsTrigger>
                  <TabsTrigger value="tests" count={output.existing_tests?.length ?? 0}>
                    <FlaskConical />
                    Tests
                  </TabsTrigger>
                  <TabsTrigger value="activity" count={output.recent_commits?.length ?? 0}>
                    <GitCommitHorizontal />
                    Activity
                  </TabsTrigger>
                </TabsList>

                {/* Shared filter for the two path-heavy tabs. */}
                <div className="mt-4 max-w-sm">
                  <SearchInput
                    value={routeQuery}
                    onChange={(event) => setRouteQuery(event.target.value)}
                    onClear={() => setRouteQuery("")}
                    placeholder="Filter paths…"
                    aria-label="Filter detected paths"
                  />
                </div>

                <TabsContent value="routes" className="mt-3">
                  <Card>
                    <CardHeader>
                      <CardTitle>Detected routes</CardTitle>
                      <CardDescription>
                        File-based and declared client routes found in the source tree.
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      {filteredRoutes.length === 0 ? (
                        <EmptyState
                          bordered={false}
                          compact
                          kind={routeQuery ? "search" : "empty"}
                          title={routeQuery ? "No routes match that filter" : "No routes detected"}
                          description={
                            routeQuery
                              ? "Try a shorter path fragment."
                              : "No supported route declarations were found on this branch."
                          }
                        />
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {filteredRoutes.map((route) => (
                            <code
                              key={route}
                              className="rounded-md border border-border bg-surface-2 px-2 py-1 font-mono text-2xs"
                            >
                              {route}
                            </code>
                          ))}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </TabsContent>

                <TabsContent value="endpoints" className="mt-3">
                  <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
                    <Card className="overflow-hidden">
                      <CardHeader>
                        <CardTitle>Detected API endpoints</CardTitle>
                        <CardDescription>Method, path and the file each was found in.</CardDescription>
                      </CardHeader>
                      {filteredEndpoints.length === 0 ? (
                        <EmptyState
                          bordered={false}
                          compact
                          kind={routeQuery ? "search" : "empty"}
                          title={routeQuery ? "No endpoints match" : "No API endpoints detected"}
                          description={
                            routeQuery
                              ? "Try a different method or path fragment."
                              : "No endpoint declarations were recognised on this branch."
                          }
                        />
                      ) : (
                        <ul className="max-h-96 divide-y divide-border overflow-y-auto">
                          {filteredEndpoints.map((endpoint, index) => (
                            <li
                              key={`${endpoint.method}-${endpoint.path}-${index}`}
                              className="flex items-center gap-3 px-4 py-2.5"
                            >
                              <Badge
                                tone={
                                  endpoint.method.toUpperCase() === "GET"
                                    ? "info"
                                    : endpoint.method.toUpperCase() === "DELETE"
                                      ? "danger"
                                      : "success"
                                }
                                size="sm"
                                className="w-16 justify-center font-mono uppercase"
                              >
                                {endpoint.method}
                              </Badge>
                              <code className="min-w-0 flex-1 truncate font-mono text-2xs">
                                {endpoint.path}
                              </code>
                              <span
                                className="hidden max-w-48 truncate text-2xs text-subtle-foreground sm:block"
                                title={endpoint.source}
                              >
                                {endpoint.source}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </Card>

                    <Card>
                      <CardHeader>
                        <CardTitle>Methods</CardTitle>
                        <CardDescription>Endpoint count by HTTP verb.</CardDescription>
                      </CardHeader>
                      <CardContent className="p-4">
                        {methodSplit.length === 0 ? (
                          <EmptyState
                            bordered={false}
                            compact
                            kind="empty"
                            title="No endpoints"
                            description="Nothing to break down yet."
                          />
                        ) : (
                          <DistributionBarChart data={methodSplit} horizontal height={200} />
                        )}
                      </CardContent>
                    </Card>
                  </div>
                </TabsContent>

                <TabsContent value="components" className="mt-3">
                  <Card className="overflow-hidden">
                    <CardHeader>
                      <CardTitle>Detected components</CardTitle>
                      <CardDescription>Source files matching component conventions.</CardDescription>
                    </CardHeader>
                    {(output.components ?? []).length === 0 ? (
                      <EmptyState
                        bordered={false}
                        compact
                        kind="empty"
                        title="No components detected"
                        description="No files matched the analyzer's component patterns."
                      />
                    ) : (
                      <ul className="max-h-96 divide-y divide-border overflow-y-auto">
                        {(output.components ?? []).map((component) => (
                          <li key={component} className="flex items-center gap-2.5 px-4 py-2">
                            <FileCode2 className="size-3.5 shrink-0 text-subtle-foreground" aria-hidden />
                            <code className="min-w-0 truncate font-mono text-2xs">{component}</code>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Card>
                </TabsContent>

                <TabsContent value="tests" className="mt-3">
                  <Card className="overflow-hidden">
                    <CardHeader
                      action={
                        testRatio !== null ? (
                          <div className="w-32">
                            <Progress
                              value={testRatio}
                              size="sm"
                              tone={testRatio >= 60 ? "success" : testRatio >= 30 ? "warning" : "danger"}
                              label="Test file ratio"
                            />
                            <p className="mt-1 text-right text-2xs tabular text-subtle-foreground">
                              {testRatio.toFixed(0)}% of surface
                            </p>
                          </div>
                        ) : null
                      }
                    >
                      <CardTitle>Existing test files</CardTitle>
                      <CardDescription>
                        Detected by filename convention — this is a file count, not line coverage.
                      </CardDescription>
                    </CardHeader>
                    {(output.existing_tests ?? []).length === 0 ? (
                      <EmptyState
                        bordered={false}
                        compact
                        kind="empty"
                        icon={FlaskConical}
                        title="No test files detected"
                        description="Nothing on this branch matched a known test file pattern. Generating draft cases from detected routes is a reasonable place to start."
                        action={
                          <Link
                            href={"/generator" as Route}
                            className="inline-flex h-8 items-center gap-2 rounded-md border border-border bg-surface-2 px-3 text-xs font-medium transition hover:bg-surface-3"
                          >
                            <Play className="size-3.5" />
                            Open AI Generator
                          </Link>
                        }
                      />
                    ) : (
                      <ul className="max-h-96 divide-y divide-border overflow-y-auto">
                        {(output.existing_tests ?? []).map((testFile) => (
                          <li key={testFile} className="flex items-center gap-2.5 px-4 py-2">
                            <FlaskConical className="size-3.5 shrink-0 text-success" aria-hidden />
                            <code className="min-w-0 truncate font-mono text-2xs">{testFile}</code>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Card>
                </TabsContent>

                <TabsContent value="activity" className="mt-3">
                  <div className="grid gap-4 lg:grid-cols-2">
                    <Card className="overflow-hidden">
                      <CardHeader>
                        <CardTitle>Recent commits</CardTitle>
                        <CardDescription>Latest commits on the indexed branch.</CardDescription>
                      </CardHeader>
                      {(output.recent_commits ?? []).length === 0 ? (
                        <EmptyState
                          bordered={false}
                          compact
                          kind="empty"
                          title="No commits returned"
                          description="GitHub returned no commit history for this branch."
                        />
                      ) : (
                        <ul className="max-h-80 divide-y divide-border overflow-y-auto">
                          {(output.recent_commits ?? []).map((commit) => (
                            <li key={commit.sha} className="flex items-start gap-3 px-4 py-2.5">
                              <code className="mt-0.5 shrink-0 rounded bg-surface-3 px-1.5 py-0.5 font-mono text-2xs text-primary">
                                {formatSha(commit.sha)}
                              </code>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs">{commit.message.split("\n")[0]}</p>
                                {commit.date ? (
                                  <p className="text-2xs text-subtle-foreground">
                                    {formatRelativeTime(commit.date)}
                                  </p>
                                ) : null}
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </Card>

                    <Card className="overflow-hidden">
                      <CardHeader
                        action={
                          <Link
                            href={"/pull-requests" as Route}
                            className="text-xs text-muted-foreground transition hover:text-foreground"
                          >
                            View all
                          </Link>
                        }
                      >
                        <CardTitle>Open pull requests</CardTitle>
                        <CardDescription>Recorded when this branch was indexed.</CardDescription>
                      </CardHeader>
                      {(output.open_pull_requests ?? []).length === 0 ? (
                        <EmptyState
                          bordered={false}
                          compact
                          kind="empty"
                          icon={GitPullRequest}
                          title="No open pull requests"
                          description="Nothing was open at the time of indexing."
                        />
                      ) : (
                        <ul className="max-h-80 divide-y divide-border overflow-y-auto">
                          {(output.open_pull_requests ?? []).map((pullRequest, index) => (
                            <li key={`${pullRequest.number ?? index}`} className="px-4 py-2.5">
                              <a
                                href={pullRequest.url ?? undefined}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-start gap-2.5 transition hover:text-primary"
                              >
                                <GitPullRequest className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden />
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-xs">
                                    <span className="text-subtle-foreground">
                                      #{pullRequest.number ?? "—"}
                                    </span>{" "}
                                    {pullRequest.title}
                                  </p>
                                  {pullRequest.updated_at ? (
                                    <p className="text-2xs text-subtle-foreground">
                                      Updated {formatRelativeTime(pullRequest.updated_at)}
                                    </p>
                                  ) : null}
                                </div>
                              </a>
                            </li>
                          ))}
                        </ul>
                      )}
                    </Card>
                  </div>
                </TabsContent>
              </Tabs>

              <p className="text-2xs leading-4 text-subtle-foreground">
                Analysis is deterministic static inspection — file-tree and regex heuristics over at most
                40 fetched files. It records {humanizeToken(output.kind ?? "repository analysis").toLowerCase()} and
                does not execute or semantically interpret the code.
              </p>
            </>
          )}
        </div>
      )}
    </>
  );
}
