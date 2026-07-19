"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, FormInput, Globe2, MousePointerClick, Route, ScanLine, type LucideIcon } from "lucide-react";
import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { apiBaseUrl, getStoredAuthSession, persistSelectedProject, readApiError } from "@/lib/auth-client";

type ScanPage = {
  url: string;
  title?: string | null;
  headings: string[];
  forms: unknown[];
  buttons: unknown[];
  dropdowns: unknown[];
  outbound_links: string[];
};

type ScanResult = {
  id: string;
  url: string;
  status: string;
  pages_crawled: number;
  forms_detected: number;
  buttons_detected: number;
  dropdowns_detected: number;
  workflows_detected: number;
  user_flow_graph: {
    nodes: Array<{ id: string; label: string; url: string; workflows: string[]; forms: number; buttons: number; dropdowns: number }>;
    edges: Array<{ source: string; target: string }>;
  };
  application_map: {
    root_url: string;
    pages: ScanPage[];
  };
  coverage_map: Record<string, { covered: number; total: number; percent: number } | string[]>;
  errors: Array<{ url: string; status?: number; message: string }>;
};

type MetricCard = [string, number, LucideIcon, "green" | "cyan" | "amber"];

type Project = {
  id: string;
  name: string;
  base_url?: string | null;
};

function projectNameFromUrl(rawUrl: string) {
  try {
    const parsedUrl = new URL(rawUrl);
    return parsedUrl.hostname.replace(/^www\./, "") || "Website scan project";
  } catch {
    return "Website scan project";
  }
}

export default function ScannerPage() {
  const reportRef = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState("");
  const [maxPages, setMaxPages] = useState(50);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const coverageItems = useMemo(() => {
    if (!result) return [];
    return Object.entries(result.coverage_map).filter(([, value]) => !Array.isArray(value)) as Array<
      [string, { covered: number; total: number; percent: number }]
    >;
  }, [result]);
  const zeroPageScanIssue = result && result.pages_crawled === 0 && result.errors.length > 0 ? result.errors[0] : null;

  useEffect(() => {
    if (result) {
      reportRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [result]);

  async function ensureProject(accessToken: string, organizationId: string) {
    const authHeaders = {
      accept: "application/json",
      authorization: `Bearer ${accessToken}`,
      "x-qautoai-organization-id": organizationId
    };
    const storedProjectId = localStorage.getItem("qautoai.projectId");
    if (storedProjectId) {
      return storedProjectId;
    }

    setStatusMessage("Checking projects...");
    const projectsResponse = await fetch(`${apiBaseUrl}/projects`, {
      headers: authHeaders
    });
    if (!projectsResponse.ok) {
      throw new Error(await readApiError(projectsResponse));
    }

    const projects = (await projectsResponse.json()) as Project[];
    if (projects[0]) {
      persistSelectedProject(projects[0].id);
      return projects[0].id;
    }

    setStatusMessage("Creating project for this scan...");
    const createResponse = await fetch(`${apiBaseUrl}/projects`, {
      method: "POST",
      headers: {
        ...authHeaders,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        name: projectNameFromUrl(url),
        base_url: url,
        description: "Created from Website Scanner"
      })
    });
    if (!createResponse.ok) {
      throw new Error(await readApiError(createResponse));
    }

    const project = (await createResponse.json()) as Project;
    persistSelectedProject(project.id);
    return project.id;
  }

  async function submitScan(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setStatusMessage(null);

    try {
      const { accessToken, organizationId } = getStoredAuthSession();
      if (!accessToken || !organizationId) {
        throw new Error("Log in or sign up before running a website scan.");
      }

      const projectId = await ensureProject(accessToken, organizationId);
      setStatusMessage("Scanning website...");
      const response = await fetch("/api/scanner/website", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${accessToken}`,
          "x-qautoai-organization-id": organizationId
        },
        body: JSON.stringify({ url, maxPages, maxDepth: 4, projectId })
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.detail ?? "Website scan failed");
      }
      setResult(payload);
      setStatusMessage(
        payload.pages_crawled > 0
          ? "Website scan completed successfully. Report generated below."
          : "Scan finished, but the target site did not return crawlable HTML. See the report details below."
      );
    } catch (scanError) {
      setError(scanError instanceof Error ? scanError.message : "Website scan failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="Website scanner"
        title="Crawl, understand, and map application behavior."
        description="Enter a URL and QAutoAI crawls same-origin pages, detects navigation, forms, buttons, dropdowns, workflows, and builds user-flow, application, and coverage maps."
        action={<Button form="website-scan-form" disabled={loading || !url}><ScanLine className="h-4 w-4" />{loading ? "Scanning" : "Start scan"}</Button>}
      />

      <Card>
        <CardContent>
          <form id="website-scan-form" onSubmit={submitScan} className="grid gap-3 p-4 md:grid-cols-[1fr_160px_auto]">
            <Input
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://example.com"
              aria-label="Website URL"
              required
            />
            <Input
              type="number"
              min={1}
              max={250}
              value={maxPages}
              onChange={(event) => setMaxPages(Number(event.target.value))}
              aria-label="Maximum pages"
            />
            <Button disabled={loading || !url}>{loading ? "Scanning" : "Scan website"}</Button>
          </form>
        </CardContent>
      </Card>

      {error && (
        <div className="mt-4 flex items-start gap-3 rounded-lg border border-red-400/25 bg-red-400/10 p-4 text-sm text-red-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {statusMessage && !error && (
        <div className="mt-4 flex items-start gap-3 rounded-lg border border-primary/25 bg-primary/10 p-4 text-sm text-primary">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          {statusMessage}
        </div>
      )}

      {!result && !error && (
        <Card className="mt-4">
          <CardContent className="grid min-h-72 place-items-center p-8 text-center">
            <div>
              <Globe2 className="mx-auto h-10 w-10 text-primary" />
              <h3 className="mt-4 text-lg font-semibold">No scan has been run yet</h3>
              <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
                Submit a URL to crawl the site and generate maps from real page structure.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {result && (
        <div ref={reportRef} className="mt-6 space-y-4 scroll-mt-24">
          <div className="rounded-lg border border-border bg-white/[0.025] p-4 md:p-5">
            <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
              <div className="min-w-0">
                <Badge tone={result.status === "completed" ? "green" : "amber"}>Scan report</Badge>
                <h3 className="mt-3 text-xl font-semibold">Website scanner report</h3>
                <p className="mt-2 max-w-full break-all text-sm text-muted-foreground">{result.url}</p>
              </div>
              <div className="shrink-0 rounded-md border border-border bg-background/60 px-3 py-2 text-sm text-muted-foreground">
                Report ID <span className="text-foreground">{result.id.slice(0, 8)}</span>
              </div>
            </div>
          </div>

          {zeroPageScanIssue && (
            <div className="flex items-start gap-3 rounded-lg border border-amber-400/25 bg-amber-400/10 p-4 text-sm text-amber-100">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0">
                <div className="font-medium">The target site blocked or rejected the crawler.</div>
                <p className="mt-1 leading-6 text-muted-foreground">
                  {zeroPageScanIssue.message}
                  {zeroPageScanIssue.status ? ` (HTTP ${zeroPageScanIssue.status})` : ""}. No HTML pages were available to build a user flow graph,
                  application map, or coverage map.
                </p>
                <p className="mt-1 break-all text-xs text-muted-foreground">{zeroPageScanIssue.url}</p>
              </div>
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-5">
            {([
              ["Pages crawled", result.pages_crawled, Globe2, "green"],
              ["Forms detected", result.forms_detected, FormInput, "cyan"],
              ["Buttons detected", result.buttons_detected, MousePointerClick, "green"],
              ["Dropdowns detected", result.dropdowns_detected, Route, "amber"],
              ["Workflows", result.workflows_detected, Route, "cyan"]
            ] satisfies MetricCard[]).map(([label, value, Icon, tone]) => (
              <Card key={label as string} className="min-w-0 overflow-hidden">
                <CardContent className="p-5">
                  <Icon className="h-5 w-5 text-primary" />
                  <div className="mt-4 text-3xl font-semibold">{value as number}</div>
                  <div className="mt-2 flex min-w-0 flex-col gap-2 text-sm text-muted-foreground">
                    <span className="truncate">{label as string}</span>
                    <Badge tone={tone}>{result.status}</Badge>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
            <Card className="min-w-0 overflow-hidden">
              <CardHeader>
                <CardTitle>User flow graph</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid-surface max-h-[32rem] min-h-96 overflow-auto rounded-lg border border-border p-4 md:p-6">
                  {result.user_flow_graph.nodes.length === 0 ? (
                    <div className="grid min-h-72 place-items-center text-center">
                      <div>
                        <AlertTriangle className="mx-auto h-8 w-8 text-amber-200" />
                        <p className="mt-3 text-sm font-medium">No HTML pages were crawled</p>
                        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">
                          The scanner only maps pages it can fetch as HTML. This target returned an error or browser challenge before page content was available.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2">
                      {result.user_flow_graph.nodes.slice(0, 24).map((node) => (
                        <div key={node.id} className="min-w-0 rounded-lg border border-border bg-[#07100f] px-4 py-3 text-sm" title={node.url}>
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="h-2 w-2 shrink-0 rounded-full bg-primary" />
                            <span className="min-w-0 truncate font-medium">{node.label || node.url}</span>
                          </div>
                          <div className="mt-2 truncate text-xs text-muted-foreground">{node.url}</div>
                          <div className="mt-3 flex flex-wrap gap-2">
                            <Badge tone="cyan">{node.forms} forms</Badge>
                            <Badge tone="green">{node.buttons} buttons</Badge>
                            <Badge tone="amber">{node.dropdowns} dropdowns</Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card className="min-w-0 overflow-hidden">
              <CardHeader>
                <CardTitle>Test coverage map</CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                {coverageItems.map(([label, value]) => (
                  <div key={label}>
                    <div className="mb-2 flex justify-between text-sm capitalize">
                      <span>{label.replaceAll("_", " ")}</span>
                      <span className="text-muted-foreground">
                        {value.covered}/{value.total} · {value.percent}%
                      </span>
                    </div>
                    <Progress value={value.percent} />
                  </div>
                ))}
                {Array.isArray(result.coverage_map.workflows) && result.coverage_map.workflows.length > 0 && (
                  <div>
                    <div className="mb-2 text-sm">Detected workflows</div>
                    <div className="flex flex-wrap gap-2">
                      {result.coverage_map.workflows.map((workflow) => (
                        <Badge key={workflow}>{workflow}</Badge>
                      ))}
                    </div>
                  </div>
                )}
                {coverageItems.length === 0 && (
                  <p className="text-sm text-muted-foreground">No coverage dimensions were returned for this scan.</p>
                )}
              </CardContent>
            </Card>
          </div>

          {result.errors.length > 0 && (
            <Card className="mt-4 overflow-hidden">
              <CardHeader>
                <CardTitle>Scanner warnings</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {result.errors.map((scanError) => (
                  <div key={`${scanError.url}-${scanError.message}`} className="min-w-0 rounded-md border border-amber-400/25 bg-amber-400/10 p-3 text-sm">
                    <div className="font-medium text-amber-100">{scanError.message}</div>
                    <div className="mt-1 break-all text-xs text-muted-foreground">{scanError.url}</div>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          <Card className="mt-4 min-w-0 overflow-hidden">
            <CardHeader>
              <CardTitle>Application map</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="max-w-full overflow-x-auto rounded-lg border border-border">
                {result.application_map.pages.length === 0 ? (
                  <div className="grid min-h-40 place-items-center p-6 text-center text-sm text-muted-foreground">
                    No application pages were available to map.
                  </div>
                ) : (
                  <table className="w-full min-w-[760px] table-fixed text-left text-sm">
                    <thead className="text-muted-foreground">
                      <tr className="border-b border-border">
                        <th className="w-[52%] px-3 py-3 font-medium">Page</th>
                        <th className="px-3 py-3 font-medium">Forms</th>
                        <th className="px-3 py-3 font-medium">Buttons</th>
                        <th className="px-3 py-3 font-medium">Dropdowns</th>
                        <th className="px-3 py-3 font-medium">Links</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.application_map.pages.map((page) => (
                        <tr key={page.url} className="border-b border-border/70">
                          <td className="min-w-0 px-3 py-3">
                            <div className="truncate font-medium">{page.title || page.url}</div>
                            <div className="truncate text-xs text-muted-foreground">{page.url}</div>
                          </td>
                          <td className="px-3 py-3 text-muted-foreground">{page.forms.length}</td>
                          <td className="px-3 py-3 text-muted-foreground">{page.buttons.length}</td>
                          <td className="px-3 py-3 text-muted-foreground">{page.dropdowns.length}</td>
                          <td className="px-3 py-3 text-muted-foreground">{page.outbound_links.length}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}
