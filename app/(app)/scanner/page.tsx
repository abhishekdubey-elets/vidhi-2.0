"use client";

import * as React from "react";
import {
  AlertTriangle,
  ExternalLink,
  FileText,
  Globe2,
  History,
  Link2,
  MousePointerClick,
  Network,
  Route as RouteIcon,
  ScanLine,
  SquareStack,
  TriangleAlert,
  Workflow
} from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { invalidate, useMutation, useQuery } from "@/hooks/use-query";
import { useDataTable } from "@/hooks/use-data-table";
import { createProject, createWebsiteScan, keys, listWebsiteScans } from "@/lib/api/endpoints";
import { errorMessage } from "@/lib/api/client";
import type { ScanPage, WebsiteScan } from "@/lib/api/types";
import { buildCoverageTrend } from "@/lib/analytics";
import { CoverageTrendChart } from "@/components/charts/lazy";
import { NavigationGraph } from "@/components/scanner/navigation-graph-lazy";
import { PageDrawer } from "@/components/scanner/page-drawer";
import { ScanProgress } from "@/components/scanner/scan-progress";
import { MetricCard } from "@/components/dashboard/stat-card";
import { DataState, isBlocked } from "@/components/data-state";
import { PageHeading } from "@/components/page-heading";
import { EmptyState, ErrorBanner } from "@/components/empty-state";
import { Badge, StatusChip } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, SearchInput } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Pagination } from "@/components/ui/pagination";
import { SkeletonList } from "@/components/ui/skeleton";
import { SortableTH, Table, TableWrap, TBody, TD, THead, TR } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { formatNumber, formatRelativeTime } from "@/lib/format";

type PageSortKey = "url" | "title" | "forms" | "buttons" | "dropdowns" | "links";

function hostnameOf(rawUrl: string) {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, "") || "Website scan project";
  } catch {
    return "Website scan project";
  }
}

/**
 * Website scanner.
 *
 * Every figure on this screen comes from the stored scan record: page,
 * form, button and dropdown counts, the flow graph, the coverage map and the
 * crawler's own error list. Nothing is estimated.
 */
export default function ScannerPage() {
  const { authenticated, projectId, project, isLoading: workspaceLoading, selectProject } = useWorkspace();
  const toast = useToast();

  const [url, setUrl] = React.useState("");
  const [maxPages, setMaxPages] = React.useState(50);
  const [maxDepth, setMaxDepth] = React.useState(4);
  const [activeScanId, setActiveScanId] = React.useState<string | null>(null);
  const [selectedPage, setSelectedPage] = React.useState<ScanPage | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);

  const scans = useQuery<WebsiteScan[]>(
    projectId ? keys.websiteScans(projectId) : null,
    () => listWebsiteScans(projectId!),
    { enabled: Boolean(projectId) }
  );

  const scanRows = React.useMemo(() => scans.data ?? [], [scans.data]);

  // Default to the newest scan; `activeScanId` pins a specific one from history.
  const activeScan = React.useMemo(
    () => scanRows.find((scan) => scan.id === activeScanId) ?? scanRows[0] ?? null,
    [scanRows, activeScanId]
  );

  const runScan = useMutation(async (targetUrl: string) => {
    // The scanner is usable before a project exists — create one from the
    // hostname so a first-time user is not blocked by project setup.
    let scanProjectId = projectId;
    if (!scanProjectId) {
      const created = await createProject({
        name: hostnameOf(targetUrl),
        base_url: targetUrl,
        description: "Created from Website Scanner"
      });
      invalidate(keys.projects());
      selectProject(created.id);
      scanProjectId = created.id;
    }
    return createWebsiteScan(scanProjectId, {
      url: targetUrl,
      max_pages: maxPages,
      max_depth: maxDepth
    });
  });

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const trimmed = url.trim();
    if (!trimmed) return;
    try {
      // Fail fast on malformed input rather than waiting for a server round trip.
      const parsed = new URL(trimmed);
      if (!["http:", "https:"].includes(parsed.protocol)) {
        setFormError("Enter an http or https URL.");
        return;
      }
    } catch {
      setFormError("That does not look like a valid URL. Include the protocol, e.g. https://example.com");
      return;
    }

    const result = await runScan.mutate(trimmed);
    if (!result) return;

    invalidate(keys.websiteScans(result.project_id));
    setActiveScanId(result.id);

    if (result.pages_crawled === 0) {
      toast.warning(
        "Scan finished with no crawlable pages",
        "The target returned an error or a browser challenge before any HTML was available."
      );
    } else {
      toast.success(
        `Crawled ${result.pages_crawled} ${result.pages_crawled === 1 ? "page" : "pages"}`,
        `${result.forms_detected} forms and ${result.buttons_detected} buttons detected.`
      );
    }
  }

  const coverageTrend = React.useMemo(() => buildCoverageTrend(scanRows), [scanRows]);

  const pages = React.useMemo(
    () => activeScan?.application_map?.pages ?? [],
    [activeScan]
  );

  const pageTable = useDataTable<ScanPage, PageSortKey>({
    rows: pages,
    getRowId: (row) => row.url,
    searchFields: (row) => [row.url, row.title],
    sortAccessors: {
      url: (row) => row.url,
      title: (row) => row.title ?? "",
      forms: (row) => row.forms.length,
      buttons: (row) => row.buttons.length,
      dropdowns: (row) => row.dropdowns.length,
      links: (row) => row.outbound_links.length
    },
    initialSort: { key: "forms", direction: "desc" },
    pageSize: 15
  });

  // Derived issues — each is a fact recorded by the crawler, not a heuristic.
  const missingTitles = React.useMemo(() => pages.filter((page) => !page.title), [pages]);
  const orphanPages = React.useMemo(() => {
    const targets = new Set((activeScan?.user_flow_graph?.edges ?? []).map((edge) => edge.target));
    const root = activeScan?.application_map?.root_url;
    return pages.filter((page) => page.url !== root && !targets.has(page.url));
  }, [pages, activeScan]);

  const coverageBuckets = React.useMemo(() => {
    if (!activeScan?.coverage_map) return [];
    return (["pages", "navigation", "forms", "buttons", "dropdowns"] as const)
      .map((key) => ({ key, bucket: activeScan.coverage_map[key] }))
      .filter((entry): entry is { key: typeof entry.key; bucket: NonNullable<typeof entry.bucket> } =>
        Boolean(entry.bucket)
      );
  }, [activeScan]);

  const workflows = activeScan?.coverage_map?.workflows ?? [];
  const issueCount = (activeScan?.errors.length ?? 0) + missingTitles.length + orphanPages.length;

  const blockedProps = {
    authenticated,
    error: scans.error,
    onRetry: scans.refetch,
    entity: "scan history"
  };
  const blocked = isBlocked(blockedProps);

  if (blocked && !workspaceLoading) {
    return (
      <>
        <PageHeading eyebrow="Author" title="Website Scanner" description="Crawl an application and map its structure." />
        <DataState {...blockedProps} />
      </>
    );
  }

  return (
    <>
      <PageHeading
        eyebrow="Author"
        title="Website Scanner"
        description="Crawl same-origin pages to map navigation, forms, buttons, dropdowns and workflows into a coverage baseline."
        meta={
          activeScan ? (
            <>
              <StatusChip status={activeScan.status} />
              <span className="text-2xs text-subtle-foreground">
                {formatNumber(scanRows.length)} {scanRows.length === 1 ? "scan" : "scans"} recorded
                {project ? ` in ${project.name}` : ""}
              </span>
            </>
          ) : null
        }
      />

      {/* Scan form */}
      <Card className="mb-4">
        <CardHeader>
          <CardTitle>Start a crawl</CardTitle>
          <CardDescription>
            The crawler follows same-origin links only. Larger limits take proportionally longer.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="grid gap-3 lg:grid-cols-[1fr_9rem_9rem_auto] lg:items-end">
            <Field label="Target URL" htmlFor="scan-url" required>
              <Input
                id="scan-url"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="https://example.com"
                autoComplete="url"
                inputMode="url"
                aria-invalid={Boolean(formError)}
                required
              />
            </Field>
            <Field label="Max pages" htmlFor="scan-max-pages" hint="1–250">
              <Input
                id="scan-max-pages"
                type="number"
                min={1}
                max={250}
                value={maxPages}
                onChange={(event) => setMaxPages(Number(event.target.value))}
              />
            </Field>
            <Field label="Max depth" htmlFor="scan-max-depth" hint="0–10">
              <Input
                id="scan-max-depth"
                type="number"
                min={0}
                max={10}
                value={maxDepth}
                onChange={(event) => setMaxDepth(Number(event.target.value))}
              />
            </Field>
            <Button type="submit" loading={runScan.isPending} loadingText="Scanning…" disabled={!url.trim()}>
              <ScanLine />
              Start scan
            </Button>
          </form>

          {formError ? <p className="mt-2 text-xs text-danger">{formError}</p> : null}
          {runScan.error ? (
            <ErrorBanner
              className="mt-3"
              title="Scan failed"
              description={errorMessage(runScan.error)}
            />
          ) : null}
        </CardContent>
      </Card>

      {runScan.isPending ? <ScanProgress url={url} className="mb-4" /> : null}

      {scans.isLoading ? (
        <SkeletonList rows={4} />
      ) : !activeScan ? (
        <EmptyState
          kind="empty"
          icon={Globe2}
          title="No scans yet"
          description="Enter a URL above to crawl the application. QAutoAI records every page, form, button and dropdown it finds and builds a coverage baseline you can generate tests against."
          hint="Scans are stored per project and can be compared over time."
        />
      ) : (
        <div className="space-y-4">
          {/* Warn when the crawler was blocked outright. */}
          {activeScan.pages_crawled === 0 && activeScan.errors.length > 0 ? (
            <div className="flex items-start gap-3 rounded-lg border border-warning/25 bg-warning/[0.07] p-4">
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
              <div className="min-w-0">
                <p className="text-sm font-medium">The target blocked or rejected the crawler</p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  {activeScan.errors[0].message}
                  {activeScan.errors[0].status ? ` (HTTP ${activeScan.errors[0].status})` : ""}. No HTML
                  was available, so the flow graph, application map and coverage map are empty for this
                  scan.
                </p>
                <p className="mt-1 break-all font-mono text-2xs text-subtle-foreground">
                  {activeScan.errors[0].url}
                </p>
              </div>
            </div>
          ) : null}

          {/* Metrics */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <MetricCard
              label="Pages crawled"
              value={formatNumber(activeScan.pages_crawled)}
              icon={Globe2}
              tone="primary"
              detail={activeScan.application_map?.root_url}
            />
            <MetricCard
              label="Forms"
              value={formatNumber(activeScan.forms_detected)}
              icon={FileText}
              tone="info"
            />
            <MetricCard
              label="Buttons"
              value={formatNumber(activeScan.buttons_detected)}
              icon={MousePointerClick}
              tone="success"
            />
            <MetricCard
              label="Dropdowns"
              value={formatNumber(activeScan.dropdowns_detected)}
              icon={SquareStack}
              tone="warning"
            />
            <MetricCard
              label="Workflows"
              value={formatNumber(activeScan.workflows_detected)}
              icon={Workflow}
              tone="info"
            />
          </div>

          <Tabs defaultValue="map">
            <TabsList>
              <TabsTrigger value="map">
                <RouteIcon />
                Application map
              </TabsTrigger>
              <TabsTrigger value="graph">
                <Network />
                Navigation graph
              </TabsTrigger>
              <TabsTrigger value="coverage">
                <ScanLine />
                Coverage
              </TabsTrigger>
              <TabsTrigger value="issues" count={issueCount}>
                <AlertTriangle />
                Issues
              </TabsTrigger>
              <TabsTrigger value="history" count={scanRows.length}>
                <History />
                History
              </TabsTrigger>
            </TabsList>

            {/* Application map */}
            <TabsContent value="map" className="mt-4">
              <Card className="overflow-hidden">
                <div className="flex flex-col gap-2.5 border-b border-border p-3 sm:flex-row sm:items-center">
                  <div className="sm:max-w-xs sm:flex-1">
                    <SearchInput
                      value={pageTable.search}
                      onChange={(event) => pageTable.setSearch(event.target.value)}
                      onClear={() => pageTable.setSearch("")}
                      placeholder="Search pages by URL or title…"
                    />
                  </div>
                  <p className="text-xs text-muted-foreground sm:ml-auto">
                    {formatNumber(pageTable.filteredCount)} of {formatNumber(pages.length)} pages
                  </p>
                </div>

                {pages.length === 0 ? (
                  <EmptyState
                    bordered={false}
                    kind="empty"
                    icon={Globe2}
                    title="No pages mapped"
                    description="The crawler did not retrieve any HTML pages for this scan."
                  />
                ) : pageTable.rows.length === 0 ? (
                  <EmptyState
                    bordered={false}
                    kind="search"
                    title="No pages match that search"
                    description="Try a different URL fragment or page title."
                  />
                ) : (
                  <>
                    <TableWrap>
                      <Table>
                        <THead>
                          <TR className="hover:bg-transparent">
                            <SortableTH
                              label="Page"
                              direction={pageTable.directionFor("title")}
                              onSort={() => pageTable.toggleSort("title")}
                            />
                            <SortableTH
                              label="Forms"
                              align="right"
                              direction={pageTable.directionFor("forms")}
                              onSort={() => pageTable.toggleSort("forms")}
                            />
                            <SortableTH
                              label="Buttons"
                              align="right"
                              direction={pageTable.directionFor("buttons")}
                              onSort={() => pageTable.toggleSort("buttons")}
                            />
                            <SortableTH
                              label="Dropdowns"
                              align="right"
                              direction={pageTable.directionFor("dropdowns")}
                              onSort={() => pageTable.toggleSort("dropdowns")}
                            />
                            <SortableTH
                              label="Links"
                              align="right"
                              direction={pageTable.directionFor("links")}
                              onSort={() => pageTable.toggleSort("links")}
                            />
                          </TR>
                        </THead>
                        <TBody>
                          {pageTable.rows.map((page) => (
                            <TR
                              key={page.url}
                              className="cursor-pointer"
                              onClick={() => setSelectedPage(page)}
                            >
                              <TD className="max-w-md">
                                <div className="flex items-center gap-2">
                                  <span className="truncate text-xs font-medium">
                                    {page.title || "Untitled page"}
                                  </span>
                                  {!page.title ? (
                                    <Badge tone="warning" size="sm">
                                      No title
                                    </Badge>
                                  ) : null}
                                </div>
                                <span className="mt-0.5 block truncate text-2xs text-subtle-foreground">
                                  {page.url}
                                </span>
                              </TD>
                              <NumberCell value={page.forms.length} />
                              <NumberCell value={page.buttons.length} />
                              <NumberCell value={page.dropdowns.length} />
                              <NumberCell value={page.outbound_links.length} />
                            </TR>
                          ))}
                        </TBody>
                      </Table>
                    </TableWrap>
                    <Pagination
                      page={pageTable.page}
                      pageCount={pageTable.pageCount}
                      pageSize={pageTable.pageSize}
                      filteredCount={pageTable.filteredCount}
                      totalCount={pageTable.totalCount}
                      onPageChange={pageTable.setPage}
                      onPageSizeChange={pageTable.setPageSize}
                    />
                  </>
                )}
              </Card>
            </TabsContent>

            {/* Navigation graph */}
            <TabsContent value="graph" className="mt-4">
              <Card>
                <CardHeader>
                  <CardTitle>Navigation graph</CardTitle>
                  <CardDescription>
                    Pages laid out by crawl depth from the root. Click a node to inspect its elements.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-4">
                  {(activeScan.user_flow_graph?.nodes?.length ?? 0) === 0 ? (
                    <EmptyState
                      bordered={false}
                      kind="empty"
                      icon={Network}
                      title="No navigation recorded"
                      description="A flow graph needs at least one crawlable page."
                    />
                  ) : (
                    <NavigationGraph
                      nodes={activeScan.user_flow_graph.nodes ?? []}
                      edges={activeScan.user_flow_graph.edges ?? []}
                      rootUrl={activeScan.application_map?.root_url}
                      onSelectPage={(pageUrl) => {
                        const match = pages.find((candidate) => candidate.url === pageUrl);
                        if (match) setSelectedPage(match);
                      }}
                    />
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* Coverage */}
            <TabsContent value="coverage" className="mt-4">
              <div className="grid gap-4 lg:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle>Coverage map</CardTitle>
                    <CardDescription>Elements the crawler could reach and classify.</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {coverageBuckets.length === 0 ? (
                      <EmptyState
                        bordered={false}
                        compact
                        kind="empty"
                        title="No coverage dimensions"
                        description="This scan produced no coverage map."
                      />
                    ) : (
                      coverageBuckets.map(({ key, bucket }) => (
                        <div key={key}>
                          <div className="mb-1.5 flex items-center justify-between text-xs">
                            <span className="font-medium capitalize">{key}</span>
                            <span className="tabular text-muted-foreground">
                              {formatNumber(bucket.covered)}/{formatNumber(bucket.total)} · {bucket.percent}%
                            </span>
                          </div>
                          <Progress
                            value={bucket.percent}
                            tone={bucket.percent >= 70 ? "success" : bucket.percent >= 40 ? "warning" : "danger"}
                            label={`${key} coverage`}
                          />
                        </div>
                      ))
                    )}

                    {workflows.length > 0 ? (
                      <div className="border-t border-border pt-4">
                        <p className="mb-2 text-xs font-medium">Detected workflows</p>
                        <div className="flex flex-wrap gap-1.5">
                          {workflows.map((workflow) => (
                            <Badge key={workflow} tone="accent" size="pill">
                              <Workflow className="size-3" aria-hidden />
                              {workflow}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Coverage over time</CardTitle>
                    <CardDescription>One point per recorded scan of this project.</CardDescription>
                  </CardHeader>
                  <CardContent className="p-4">
                    {coverageTrend.length < 2 ? (
                      <EmptyState
                        bordered={false}
                        compact
                        kind="empty"
                        title="Not enough scans to trend"
                        description="Run at least two scans to compare coverage over time."
                      />
                    ) : (
                      <CoverageTrendChart data={coverageTrend} />
                    )}
                  </CardContent>
                </Card>
              </div>
            </TabsContent>

            {/* Issues */}
            <TabsContent value="issues" className="mt-4">
              <div className="grid gap-4 lg:grid-cols-3">
                <IssueCard
                  title="Fetch errors"
                  description="URLs the crawler could not retrieve."
                  count={activeScan.errors.length}
                  empty="Every requested URL responded successfully."
                >
                  <ul className="divide-y divide-border">
                    {activeScan.errors.map((scanError, index) => (
                      <li key={`${scanError.url}-${index}`} className="px-3 py-2.5">
                        <div className="flex items-start gap-2">
                          <Badge tone="danger" size="sm">
                            {scanError.status ? `HTTP ${scanError.status}` : "Network"}
                          </Badge>
                          <p className="min-w-0 flex-1 text-2xs leading-4 text-muted-foreground">
                            {scanError.message}
                          </p>
                        </div>
                        <p className="mt-1 break-all font-mono text-2xs text-subtle-foreground">
                          {scanError.url}
                        </p>
                      </li>
                    ))}
                  </ul>
                </IssueCard>

                <IssueCard
                  title="Missing page titles"
                  description="Pages with no <title> element."
                  count={missingTitles.length}
                  empty="Every crawled page declares a title."
                >
                  <ul className="divide-y divide-border">
                    {missingTitles.map((page) => (
                      <li key={page.url}>
                        <button
                          type="button"
                          onClick={() => setSelectedPage(page)}
                          className="flex w-full items-center gap-2 px-3 py-2.5 text-left transition hover:bg-surface-2"
                        >
                          <Link2 className="size-3 shrink-0 text-subtle-foreground" aria-hidden />
                          <span className="min-w-0 flex-1 truncate text-2xs">{page.url}</span>
                          <ExternalLink className="size-3 shrink-0 text-subtle-foreground" aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                </IssueCard>

                <IssueCard
                  title="Unlinked pages"
                  description="Crawled pages that no other page links to."
                  count={orphanPages.length}
                  empty="Every page is reachable from another page."
                >
                  <ul className="divide-y divide-border">
                    {orphanPages.map((page) => (
                      <li key={page.url}>
                        <button
                          type="button"
                          onClick={() => setSelectedPage(page)}
                          className="flex w-full items-center gap-2 px-3 py-2.5 text-left transition hover:bg-surface-2"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-2xs font-medium">
                              {page.title || "Untitled page"}
                            </span>
                            <span className="block truncate text-2xs text-subtle-foreground">{page.url}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </IssueCard>
              </div>
            </TabsContent>

            {/* History */}
            <TabsContent value="history" className="mt-4">
              <Card className="overflow-hidden">
                <CardHeader>
                  <CardTitle>Scan history</CardTitle>
                  <CardDescription>Select a scan to load its report above.</CardDescription>
                </CardHeader>
                <ul className="divide-y divide-border">
                  {scanRows.map((scan) => {
                    const isActive = scan.id === activeScan.id;
                    return (
                      <li key={scan.id}>
                        <button
                          type="button"
                          onClick={() => setActiveScanId(scan.id)}
                          className={`flex w-full items-center gap-3 px-4 py-3 text-left transition ${
                            isActive ? "bg-primary/[0.07]" : "hover:bg-surface-2"
                          }`}
                        >
                          <StatusChip status={scan.status} size="sm" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium">{scan.url}</p>
                            <p className="text-2xs text-subtle-foreground">
                              {formatRelativeTime(scan.created_at)} ·{" "}
                              {formatNumber(scan.pages_crawled)} pages ·{" "}
                              {formatNumber(scan.forms_detected)} forms
                            </p>
                          </div>
                          {scan.errors.length > 0 ? (
                            <Badge tone="warning" size="sm">
                              {scan.errors.length} {scan.errors.length === 1 ? "error" : "errors"}
                            </Badge>
                          ) : null}
                          {isActive ? (
                            <Badge tone="primary" size="sm">
                              Viewing
                            </Badge>
                          ) : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            </TabsContent>
          </Tabs>
        </div>
      )}

      <PageDrawer page={selectedPage} onClose={() => setSelectedPage(null)} />
    </>
  );
}

function NumberCell({ value }: { value: number }) {
  return (
    <TD className="text-right">
      <span className={`text-xs tabular ${value > 0 ? "text-foreground" : "text-subtle-foreground"}`}>
        {formatNumber(value)}
      </span>
    </TD>
  );
}

function IssueCard({
  title,
  description,
  count,
  empty,
  children
}: {
  title: string;
  description: string;
  count: number;
  empty: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="overflow-hidden">
      <CardHeader
        action={
          <Badge tone={count > 0 ? "warning" : "success"} size="sm">
            {formatNumber(count)}
          </Badge>
        }
      >
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      {count === 0 ? (
        <p className="px-4 py-8 text-center text-xs text-muted-foreground">{empty}</p>
      ) : (
        <div className="max-h-80 overflow-y-auto">{children}</div>
      )}
    </Card>
  );
}
