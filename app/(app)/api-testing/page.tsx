"use client";

import * as React from "react";
import {
  ChevronRight,
  Code2,
  FileJson2,
  FolderTree,
  History,
  Link2,
  ListChecks,
  Network,
  ShieldAlert,
  UploadCloud
} from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { invalidate, useMutation, useQuery } from "@/hooks/use-query";
import {
  createProject,
  importOpenApi,
  keys,
  listInputSources,
  listTestCases
} from "@/lib/api/endpoints";
import { errorMessage } from "@/lib/api/client";
import type { OpenAPISourceTrace, ProjectInputSource, TestCase } from "@/lib/api/types";
import { MetricCard } from "@/components/dashboard/stat-card";
import { DataState, isBlocked } from "@/components/data-state";
import { PageHeading } from "@/components/page-heading";
import { EmptyState, ErrorBanner } from "@/components/empty-state";
import { Badge, StatusChip, severityTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DrawerContent } from "@/components/ui/dialog";
import { Field, Input, SearchInput, Select, Textarea } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { SkeletonList } from "@/components/ui/skeleton";
import { Segmented, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { formatNumber, formatRelativeTime, humanizeToken } from "@/lib/format";

/** The four case kinds the OpenAPI importer emits, in the order they matter. */
const CASE_KINDS = ["success", "validation", "negative", "authentication"] as const;
type CaseKind = (typeof CASE_KINDS)[number];

const METHOD_TONE: Record<string, "info" | "success" | "warning" | "danger" | "neutral"> = {
  GET: "info",
  POST: "success",
  PUT: "warning",
  PATCH: "warning",
  DELETE: "danger"
};

type Endpoint = {
  key: string;
  method: string;
  path: string;
  cases: TestCase[];
  kinds: Set<string>;
};

function traceOf(testCase: TestCase): OpenAPISourceTrace {
  return (testCase.source_trace ?? {}) as OpenAPISourceTrace;
}

function hostnameOf(rawUrl: string) {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, "") || "API testing project";
  } catch {
    return "API testing project";
  }
}

/**
 * API testing.
 *
 * The collection tree is reconstructed from `source_trace` on each imported
 * test case — the importer records `{ kind, method, path, case }` per case, so
 * grouping by method + path recovers the original operation list exactly.
 */
export default function ApiTestingPage() {
  const { authenticated, projectId, project, isLoading: workspaceLoading, selectProject } = useWorkspace();
  const toast = useToast();

  const [mode, setMode] = React.useState<"url" | "paste">("url");
  const [specUrl, setSpecUrl] = React.useState("");
  const [specContent, setSpecContent] = React.useState("");
  const [framework, setFramework] = React.useState("playwright");
  const [query, setQuery] = React.useState("");
  const [kindFilter, setKindFilter] = React.useState<"all" | CaseKind>("all");
  const [selectedCase, setSelectedCase] = React.useState<TestCase | null>(null);
  const [expanded, setExpanded] = React.useState<Set<string>>(new Set());

  const testCases = useQuery<TestCase[]>(
    projectId ? keys.testCases(projectId) : null,
    () => listTestCases(projectId!),
    { enabled: Boolean(projectId) }
  );
  const sources = useQuery<ProjectInputSource[]>(
    projectId ? keys.inputSources(projectId) : null,
    () => listInputSources(projectId!),
    { enabled: Boolean(projectId) }
  );

  // Only cases the OpenAPI importer produced carry method/path traces.
  const apiCases = React.useMemo(
    () => (testCases.data ?? []).filter((testCase) => traceOf(testCase).kind === "openapi"),
    [testCases.data]
  );

  const openApiSources = React.useMemo(
    () => (sources.data ?? []).filter((source) => source.source_type === "openapi"),
    [sources.data]
  );

  const endpoints = React.useMemo(() => {
    const map = new Map<string, Endpoint>();
    apiCases.forEach((testCase) => {
      const trace = traceOf(testCase);
      const method = (trace.method ?? "GET").toUpperCase();
      const path = trace.path ?? "/";
      const key = `${method} ${path}`;
      const existing = map.get(key) ?? { key, method, path, cases: [], kinds: new Set<string>() };
      existing.cases.push(testCase);
      if (trace.case) existing.kinds.add(trace.case);
      map.set(key, existing);
    });
    return Array.from(map.values()).sort((left, right) => left.path.localeCompare(right.path));
  }, [apiCases]);

  const filteredEndpoints = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    return endpoints.filter((endpoint) => {
      const matchesQuery =
        !needle ||
        endpoint.path.toLowerCase().includes(needle) ||
        endpoint.method.toLowerCase().includes(needle) ||
        endpoint.cases.some((testCase) => testCase.title.toLowerCase().includes(needle));
      const matchesKind = kindFilter === "all" || endpoint.kinds.has(kindFilter);
      return matchesQuery && matchesKind;
    });
  }, [endpoints, query, kindFilter]);

  const coverage = React.useMemo(() => {
    const counts: Record<CaseKind, number> = {
      success: 0,
      validation: 0,
      negative: 0,
      authentication: 0
    };
    endpoints.forEach((endpoint) => {
      CASE_KINDS.forEach((kind) => {
        if (endpoint.kinds.has(kind)) counts[kind] += 1;
      });
    });
    return counts;
  }, [endpoints]);

  const importSpec = useMutation(async () => {
    let targetProjectId = projectId;
    if (!targetProjectId) {
      // Match the scanner's behaviour — a first import should not require a
      // separate project-creation step.
      const created = await createProject({
        name: mode === "url" ? hostnameOf(specUrl) : "API testing project",
        base_url: mode === "url" ? specUrl : null,
        description: "Created from API Testing"
      });
      invalidate(keys.projects());
      selectProject(created.id);
      targetProjectId = created.id;
    }

    return importOpenApi(targetProjectId, {
      url: mode === "url" ? specUrl.trim() : null,
      content: mode === "paste" ? specContent : null,
      source_name: mode === "url" ? specUrl.trim() : "Pasted OpenAPI specification",
      default_framework: framework
    });
  });

  async function onImport(event: React.FormEvent) {
    event.preventDefault();
    const result = await importSpec.mutate();
    if (!result) return;

    invalidate(keys.testCases(result.input_source.project_id));
    invalidate(keys.inputSources(result.input_source.project_id));
    invalidate(keys.dashboard(result.input_source.project_id));

    setSpecContent("");
    toast.success(
      `Imported ${result.operation_count} ${result.operation_count === 1 ? "operation" : "operations"}`,
      `${result.created_test_cases.length} test cases generated.`
    );
  }

  const toggleEndpoint = (key: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const blockedProps = {
    authenticated,
    error: testCases.error,
    onRetry: testCases.refetch,
    entity: "API test cases"
  };
  const blocked = isBlocked(blockedProps);

  if (blocked && !workspaceLoading) {
    return (
      <>
        <PageHeading eyebrow="Author" title="API Testing" description="Import an OpenAPI specification." />
        <DataState {...blockedProps} />
      </>
    );
  }

  const canSubmit = mode === "url" ? specUrl.trim().length > 0 : specContent.trim().length > 0;

  return (
    <>
      <PageHeading
        eyebrow="Author"
        title="API Testing"
        description="Import an OpenAPI specification to generate contract, validation, negative and authentication cases for every operation."
        meta={
          endpoints.length > 0 ? (
            <span className="text-2xs text-subtle-foreground">
              {formatNumber(endpoints.length)} operations · {formatNumber(apiCases.length)} cases
              {project ? ` in ${project.name}` : ""}
            </span>
          ) : null
        }
      />

      {/* Import */}
      <Card className="mb-4">
        <CardHeader
          action={
            <Segmented
              value={mode}
              onChange={setMode}
              ariaLabel="Import method"
              options={[
                { value: "url", label: "From URL", icon: Link2 },
                { value: "paste", label: "Paste", icon: FileJson2 }
              ]}
            />
          }
        >
          <CardTitle>Import a specification</CardTitle>
          <CardDescription>OpenAPI 3 or Swagger 2, as JSON or YAML.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onImport} className="space-y-3">
            {mode === "url" ? (
              <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_10rem_auto] md:items-end">
                <Field label="Specification URL" htmlFor="spec-url" required>
                  <Input
                    id="spec-url"
                    value={specUrl}
                    onChange={(event) => setSpecUrl(event.target.value)}
                    placeholder="https://api.example.com/openapi.json"
                    inputMode="url"
                  />
                </Field>
                <Field label="Framework" htmlFor="spec-framework">
                  <Select
                    id="spec-framework"
                    value={framework}
                    onChange={(event) => setFramework(event.target.value)}
                  >
                    <option value="playwright">Playwright</option>
                    <option value="cypress">Cypress</option>
                    <option value="jest">Jest</option>
                    <option value="pytest">Pytest</option>
                    <option value="rest-assured">REST Assured</option>
                  </Select>
                </Field>
                <Button type="submit" loading={importSpec.isPending} loadingText="Importing…" disabled={!canSubmit}>
                  <UploadCloud />
                  Import
                </Button>
              </div>
            ) : (
              <>
                <Field label="Specification document" htmlFor="spec-content" required>
                  <Textarea
                    id="spec-content"
                    value={specContent}
                    onChange={(event) => setSpecContent(event.target.value)}
                    placeholder={"openapi: 3.0.0\ninfo:\n  title: Example API"}
                    className="min-h-40 font-mono text-xs"
                    spellCheck={false}
                  />
                </Field>
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <Field label="Framework" htmlFor="spec-framework-paste" className="w-40">
                    <Select
                      id="spec-framework-paste"
                      value={framework}
                      onChange={(event) => setFramework(event.target.value)}
                    >
                      <option value="playwright">Playwright</option>
                      <option value="cypress">Cypress</option>
                      <option value="jest">Jest</option>
                      <option value="pytest">Pytest</option>
                      <option value="rest-assured">REST Assured</option>
                    </Select>
                  </Field>
                  <Button type="submit" loading={importSpec.isPending} loadingText="Importing…" disabled={!canSubmit}>
                    <UploadCloud />
                    Import specification
                  </Button>
                </div>
              </>
            )}

            {importSpec.isPending ? (
              <div className="rounded-lg border border-border bg-surface-2 p-3">
                <p className="text-xs font-medium">Parsing specification…</p>
                <p className="mt-0.5 text-2xs text-subtle-foreground">
                  Reading operations and generating a case set per endpoint.
                </p>
                <Progress value={null} className="mt-2.5" size="sm" label="Importing specification" />
              </div>
            ) : null}

            {importSpec.error ? (
              <ErrorBanner title="Import failed" description={errorMessage(importSpec.error)} />
            ) : null}
          </form>
        </CardContent>
      </Card>

      {testCases.isLoading ? (
        <SkeletonList rows={5} />
      ) : endpoints.length === 0 ? (
        <EmptyState
          kind="empty"
          icon={Network}
          title="No API tests yet"
          description="Import an OpenAPI document to generate a case set for every operation — a success path, request validation, negative input and an authentication check."
          hint="Both a public spec URL and a pasted document are supported."
        />
      ) : (
        <div className="space-y-4">
          {/* Coverage */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label="Operations"
              value={formatNumber(endpoints.length)}
              icon={Network}
              tone="primary"
              detail={`${formatNumber(apiCases.length)} generated cases`}
            />
            <MetricCard
              label="Success paths"
              value={formatNumber(coverage.success)}
              icon={ListChecks}
              tone="success"
              detail={`${((coverage.success / endpoints.length) * 100).toFixed(0)}% of operations`}
            />
            <MetricCard
              label="Negative cases"
              value={formatNumber(coverage.negative)}
              icon={ShieldAlert}
              tone="warning"
              detail={`${((coverage.negative / endpoints.length) * 100).toFixed(0)}% of operations`}
            />
            <MetricCard
              label="Auth checks"
              value={formatNumber(coverage.authentication)}
              icon={ShieldAlert}
              tone="info"
              detail={`${((coverage.authentication / endpoints.length) * 100).toFixed(0)}% of operations`}
            />
          </div>

          <Tabs defaultValue="collection">
            <TabsList>
              <TabsTrigger value="collection" count={endpoints.length}>
                <FolderTree />
                Collection
              </TabsTrigger>
              <TabsTrigger value="coverage">
                <ListChecks />
                Coverage
              </TabsTrigger>
              <TabsTrigger value="imports" count={openApiSources.length}>
                <History />
                Imports
              </TabsTrigger>
            </TabsList>

            {/* Collection */}
            <TabsContent value="collection" className="mt-4">
              <Card className="overflow-hidden">
                <div className="flex flex-col gap-2.5 border-b border-border p-3 sm:flex-row sm:items-center">
                  <div className="sm:max-w-xs sm:flex-1">
                    <SearchInput
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      onClear={() => setQuery("")}
                      placeholder="Search path, method or case…"
                    />
                  </div>
                  <Segmented
                    value={kindFilter}
                    onChange={setKindFilter}
                    ariaLabel="Filter by case type"
                    options={[
                      { value: "all", label: "All" },
                      ...CASE_KINDS.map((kind) => ({ value: kind, label: humanizeToken(kind) }))
                    ]}
                  />
                  <p className="text-xs text-muted-foreground sm:ml-auto">
                    {formatNumber(filteredEndpoints.length)} of {formatNumber(endpoints.length)}
                  </p>
                </div>

                {filteredEndpoints.length === 0 ? (
                  <EmptyState
                    bordered={false}
                    compact
                    kind="search"
                    title="No operations match"
                    description="Try a different path fragment or case type."
                  />
                ) : (
                  <ul className="divide-y divide-border">
                    {filteredEndpoints.map((endpoint) => {
                      const isOpen = expanded.has(endpoint.key);
                      return (
                        <li key={endpoint.key}>
                          <button
                            type="button"
                            onClick={() => toggleEndpoint(endpoint.key)}
                            aria-expanded={isOpen}
                            className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-surface-2"
                          >
                            <ChevronRight
                              className={cn(
                                "size-3.5 shrink-0 text-subtle-foreground transition-transform",
                                isOpen && "rotate-90"
                              )}
                              aria-hidden
                            />
                            <Badge
                              tone={METHOD_TONE[endpoint.method] ?? "neutral"}
                              size="sm"
                              className="w-16 justify-center font-mono"
                            >
                              {endpoint.method}
                            </Badge>
                            <code className="min-w-0 flex-1 truncate font-mono text-xs">
                              {endpoint.path}
                            </code>
                            <span className="hidden shrink-0 gap-1 sm:flex">
                              {CASE_KINDS.filter((kind) => endpoint.kinds.has(kind)).map((kind) => (
                                <span
                                  key={kind}
                                  title={humanizeToken(kind)}
                                  className={cn(
                                    "size-1.5 rounded-full",
                                    kind === "success" && "bg-success",
                                    kind === "validation" && "bg-info",
                                    kind === "negative" && "bg-warning",
                                    kind === "authentication" && "bg-chart-3"
                                  )}
                                />
                              ))}
                            </span>
                            <span className="shrink-0 text-2xs tabular text-subtle-foreground">
                              {endpoint.cases.length} {endpoint.cases.length === 1 ? "case" : "cases"}
                            </span>
                          </button>

                          {isOpen ? (
                            <ul className="bg-surface-2/50 pb-1.5">
                              {endpoint.cases.map((testCase) => {
                                const trace = traceOf(testCase);
                                return (
                                  <li key={testCase.id}>
                                    <button
                                      type="button"
                                      onClick={() => setSelectedCase(testCase)}
                                      className="flex w-full items-center gap-3 py-2 pl-14 pr-4 text-left transition hover:bg-surface-3"
                                    >
                                      <Badge tone="neutral" size="sm" className="w-24 justify-center">
                                        {humanizeToken(trace.case ?? "case")}
                                      </Badge>
                                      <span className="min-w-0 flex-1 truncate text-xs">
                                        {testCase.title}
                                      </span>
                                      <Badge tone={severityTone(testCase.priority)} size="sm">
                                        {humanizeToken(testCase.priority)}
                                      </Badge>
                                      <StatusChip status={testCase.status} size="sm" />
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>
            </TabsContent>

            {/* Coverage */}
            <TabsContent value="coverage" className="mt-4">
              <div className="grid gap-4 lg:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle>Case type coverage</CardTitle>
                    <CardDescription>
                      Share of operations that have each kind of generated case.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {CASE_KINDS.map((kind) => {
                      const covered = coverage[kind];
                      const percent = endpoints.length > 0 ? (covered / endpoints.length) * 100 : 0;
                      return (
                        <div key={kind}>
                          <div className="mb-1.5 flex items-center justify-between text-xs">
                            <span className="font-medium">{humanizeToken(kind)}</span>
                            <span className="tabular text-muted-foreground">
                              {formatNumber(covered)}/{formatNumber(endpoints.length)} · {percent.toFixed(0)}%
                            </span>
                          </div>
                          <Progress
                            value={percent}
                            tone={percent >= 80 ? "success" : percent >= 40 ? "warning" : "danger"}
                            label={`${kind} coverage`}
                          />
                        </div>
                      );
                    })}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Operations without full coverage</CardTitle>
                    <CardDescription>Endpoints missing one or more case types.</CardDescription>
                  </CardHeader>
                  <CardContent className="p-0">
                    {(() => {
                      const gaps = endpoints.filter((endpoint) => endpoint.kinds.size < CASE_KINDS.length);
                      if (gaps.length === 0) {
                        return (
                          <EmptyState
                            bordered={false}
                            compact
                            kind="empty"
                            title="Every operation is fully covered"
                            description="All four case types were generated for each endpoint."
                          />
                        );
                      }
                      return (
                        <ul className="max-h-80 divide-y divide-border overflow-y-auto">
                          {gaps.map((endpoint) => (
                            <li key={endpoint.key} className="flex items-center gap-2.5 px-4 py-2.5">
                              <Badge
                                tone={METHOD_TONE[endpoint.method] ?? "neutral"}
                                size="sm"
                                className="w-14 justify-center font-mono"
                              >
                                {endpoint.method}
                              </Badge>
                              <code className="min-w-0 flex-1 truncate font-mono text-2xs">
                                {endpoint.path}
                              </code>
                              <span className="shrink-0 text-2xs text-subtle-foreground">
                                missing{" "}
                                {CASE_KINDS.filter((kind) => !endpoint.kinds.has(kind)).join(", ")}
                              </span>
                            </li>
                          ))}
                        </ul>
                      );
                    })()}
                  </CardContent>
                </Card>
              </div>
            </TabsContent>

            {/* Imports */}
            <TabsContent value="imports" className="mt-4">
              <Card className="overflow-hidden">
                <CardHeader>
                  <CardTitle>Import history</CardTitle>
                  <CardDescription>Every specification imported into this project.</CardDescription>
                </CardHeader>
                {openApiSources.length === 0 ? (
                  <EmptyState
                    bordered={false}
                    compact
                    kind="empty"
                    title="No imports recorded"
                    description="Imported specifications are stored as input sources."
                  />
                ) : (
                  <ul className="divide-y divide-border">
                    {openApiSources.map((source) => {
                      const metadata = source.metadata as {
                        title?: string;
                        version?: string;
                        operation_count?: number;
                        test_case_count?: number;
                      };
                      return (
                        <li key={source.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <FileJson2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                              <p className="truncate text-xs font-medium">
                                {metadata.title || source.name}
                              </p>
                              {metadata.version ? (
                                <Badge tone="neutral" size="sm">
                                  v{metadata.version}
                                </Badge>
                              ) : null}
                            </div>
                            {source.uri ? (
                              <p className="mt-0.5 truncate font-mono text-2xs text-subtle-foreground">
                                {source.uri}
                              </p>
                            ) : null}
                            {source.error_message ? (
                              <p className="mt-1 text-2xs text-danger">{source.error_message}</p>
                            ) : null}
                          </div>

                          <div className="flex shrink-0 items-center gap-3">
                            {metadata.operation_count !== undefined ? (
                              <span className="text-2xs tabular text-muted-foreground">
                                {formatNumber(metadata.operation_count)} ops ·{" "}
                                {formatNumber(metadata.test_case_count ?? 0)} cases
                              </span>
                            ) : null}
                            <span className="text-2xs text-subtle-foreground">
                              {formatRelativeTime(source.created_at)}
                            </span>
                            <StatusChip status={source.status} size="sm" />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>
            </TabsContent>
          </Tabs>
        </div>
      )}

      <TestCaseDrawer testCase={selectedCase} onClose={() => setSelectedCase(null)} />
    </>
  );
}

function TestCaseDrawer({ testCase, onClose }: { testCase: TestCase | null; onClose: () => void }) {
  const trace = testCase ? traceOf(testCase) : null;

  return (
    <Dialog open={Boolean(testCase)} onOpenChange={(open) => !open && onClose()}>
      {testCase && trace ? (
        <DrawerContent aria-label="Test case detail" width="max-w-2xl">
          <div className="border-b border-border px-5 py-4 pr-12">
            <div className="flex items-center gap-2">
              {trace.method ? (
                <Badge
                  tone={METHOD_TONE[trace.method.toUpperCase()] ?? "neutral"}
                  size="sm"
                  className="font-mono"
                >
                  {trace.method.toUpperCase()}
                </Badge>
              ) : null}
              <code className="min-w-0 truncate font-mono text-xs">{trace.path}</code>
            </div>
            <h2 className="mt-1.5 text-sm font-semibold">{testCase.title}</h2>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto p-5">
            <dl className="divide-y divide-border rounded-lg border border-border">
              <Row label="Case type" value={<Badge tone="neutral" size="sm">{humanizeToken(trace.case ?? "case")}</Badge>} />
              <Row label="Category" value={<span className="text-xs">{humanizeToken(testCase.category)}</span>} />
              <Row
                label="Priority"
                value={
                  <Badge tone={severityTone(testCase.priority)} size="sm">
                    {humanizeToken(testCase.priority)}
                  </Badge>
                }
              />
              <Row label="Status" value={<StatusChip status={testCase.status} size="sm" />} />
              <Row label="Framework" value={<span className="text-xs">{testCase.framework}</span>} />
              <Row label="Created" value={<span className="text-xs">{formatRelativeTime(testCase.created_at)}</span>} />
            </dl>

            <section>
              <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-subtle-foreground">
                <Code2 className="size-3.5" aria-hidden />
                Generated code
              </h3>
              {testCase.code ? (
                <pre className="max-h-96 overflow-auto rounded-lg border border-border bg-surface-2 p-3.5 font-mono text-2xs leading-5">
                  <code>{testCase.code}</code>
                </pre>
              ) : (
                <p className="rounded-lg border border-dashed border-border bg-surface-2 px-4 py-6 text-center text-xs text-muted-foreground">
                  This case was stored without a code body.
                </p>
              )}
            </section>
          </div>
        </DrawerContent>
      ) : null}
    </Dialog>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-3 py-2.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
