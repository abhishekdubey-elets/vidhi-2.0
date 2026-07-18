"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, FormInput, Globe2, MousePointerClick, Route, ScanLine, type LucideIcon } from "lucide-react";
import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";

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

export default function ScannerPage() {
  const [url, setUrl] = useState("");
  const [maxPages, setMaxPages] = useState(50);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const coverageItems = useMemo(() => {
    if (!result) return [];
    return Object.entries(result.coverage_map).filter(([, value]) => !Array.isArray(value)) as Array<
      [string, { covered: number; total: number; percent: number }]
    >;
  }, [result]);

  async function submitScan(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/scanner/website", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url, maxPages, maxDepth: 4 })
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.detail ?? "Website scan failed");
      }
      setResult(payload);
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
        <>
          <div className="mt-4 grid gap-4 lg:grid-cols-5">
            {([
              ["Pages crawled", result.pages_crawled, Globe2, "green"],
              ["Forms detected", result.forms_detected, FormInput, "cyan"],
              ["Buttons detected", result.buttons_detected, MousePointerClick, "green"],
              ["Dropdowns detected", result.dropdowns_detected, Route, "amber"],
              ["Workflows", result.workflows_detected, Route, "cyan"]
            ] satisfies MetricCard[]).map(([label, value, Icon, tone]) => (
              <Card key={label as string}>
                <CardContent className="p-5">
                  <Icon className="h-5 w-5 text-primary" />
                  <div className="mt-4 text-3xl font-semibold">{value as number}</div>
                  <div className="mt-1 flex items-center justify-between text-sm text-muted-foreground">
                    {label as string}
                    <Badge tone={tone}>{result.status}</Badge>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
            <Card>
              <CardHeader>
                <CardTitle>User flow graph</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid-surface min-h-96 rounded-lg border border-border p-6">
                  {result.user_flow_graph.nodes.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No HTML pages were crawled.</p>
                  ) : (
                    result.user_flow_graph.nodes.slice(0, 24).map((node, index) => (
                      <div
                        key={node.id}
                        className="mb-3 inline-flex max-w-full items-center justify-between rounded-lg border border-border bg-[#07100f] px-4 py-3 text-sm"
                        style={{ marginLeft: `${(index % 3) * 36}px` }}
                        title={node.url}
                      >
                        <span className="max-w-56 truncate">{node.label || node.url}</span>
                        <span className="ml-3 h-2 w-2 rounded-full bg-primary" />
                      </div>
                    ))
                  )}
                </div>
              </CardContent>
            </Card>

            <Card>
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
              </CardContent>
            </Card>
          </div>

          <Card className="mt-4">
            <CardHeader>
              <CardTitle>Application map</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[860px] text-left text-sm">
                  <thead className="text-muted-foreground">
                    <tr className="border-b border-border">
                      <th className="py-3 font-medium">Page</th>
                      <th className="py-3 font-medium">Forms</th>
                      <th className="py-3 font-medium">Buttons</th>
                      <th className="py-3 font-medium">Dropdowns</th>
                      <th className="py-3 font-medium">Links</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.application_map.pages.map((page) => (
                      <tr key={page.url} className="border-b border-border/70">
                        <td className="py-3">
                          <div className="font-medium">{page.title || page.url}</div>
                          <div className="max-w-xl truncate text-xs text-muted-foreground">{page.url}</div>
                        </td>
                        <td className="py-3 text-muted-foreground">{page.forms.length}</td>
                        <td className="py-3 text-muted-foreground">{page.buttons.length}</td>
                        <td className="py-3 text-muted-foreground">{page.dropdowns.length}</td>
                        <td className="py-3 text-muted-foreground">{page.outbound_links.length}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </>
  );
}
