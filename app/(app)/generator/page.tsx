"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, FileCode2, Loader2, Wand2 } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { apiBaseUrl, getStoredAuthSession, persistSelectedProject, readApiError } from "@/lib/auth-client";

type Project = { id: string; name: string };
type GeneratedTestCase = { id: string; title: string; framework: string; category: string; priority: string; code?: string | null };
type GenerationResult = { analysis: { output: { summary?: string } }; created_test_cases: GeneratedTestCase[] };

const categories = [
  ["smoke", "Smoke"], ["functional", "Functional"], ["regression", "Regression"], ["integration", "Integration"], ["api", "API"], ["ui", "UI"], ["accessibility", "Accessibility"], ["negative", "Negative"], ["boundary", "Boundary"], ["security", "Security"], ["performance", "Performance"], ["edge_case", "Edge case"]
] as const;

export default function GeneratorPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [sourceName, setSourceName] = useState("Natural language requirement");
  const [context, setContext] = useState("");
  const [framework, setFramework] = useState("playwright");
  const [selectedCategories, setSelectedCategories] = useState<string[]>(["smoke", "functional", "regression", "negative", "boundary"]);
  const [result, setResult] = useState<GenerationResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const headers = useCallback(() => {
    const { accessToken, organizationId } = getStoredAuthSession();
    return accessToken && organizationId ? { accept: "application/json", authorization: `Bearer ${accessToken}`, "x-qautoai-organization-id": organizationId } : null;
  }, []);

  useEffect(() => {
    async function load() {
      const requestHeaders = headers();
      if (!requestHeaders) {
        setError("Log in or sign up to generate test cases.");
        setLoading(false);
        return;
      }
      try {
        const response = await fetch(`${apiBaseUrl}/projects`, { headers: requestHeaders });
        if (!response.ok) throw new Error(await readApiError(response));
        const availableProjects = (await response.json()) as Project[];
        const selected = availableProjects.find((project) => project.id === localStorage.getItem("qautoai.projectId")) ?? availableProjects[0];
        setProjects(availableProjects);
        if (selected) {
          setProjectId(selected.id);
          persistSelectedProject(selected.id);
        }
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Unable to load projects.");
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [headers]);

  function toggleCategory(category: string) {
    setSelectedCategories((current) => current.includes(category) ? current.filter((item) => item !== category) : [...current, category]);
  }

  async function generate() {
    const requestHeaders = headers();
    if (!requestHeaders || !projectId || !context.trim() || selectedCategories.length === 0) return;
    setGenerating(true);
    setError(null);
    setResult(null);
    try {
      const response = await fetch(`${apiBaseUrl}/projects/${projectId}/ai/generate-tests`, {
        method: "POST",
        headers: { ...requestHeaders, "content-type": "application/json" },
        body: JSON.stringify({ context: context.trim(), source_name: sourceName.trim() || "Natural language requirement", framework, categories: selectedCategories })
      });
      if (!response.ok) throw new Error(await readApiError(response));
      setResult((await response.json()) as GenerationResult);
    } catch (generationError) {
      setError(generationError instanceof Error ? generationError.message : "Unable to generate test cases.");
    } finally {
      setGenerating(false);
    }
  }

  return <>
    <PageHeading eyebrow="AI test case generator" title="Create persisted test suites from product context." description="Generation uses the configured AI provider and stores every generated draft case in the selected project." action={<Button onClick={generate} disabled={loading || generating || !projectId || !context.trim() || selectedCategories.length === 0}>{generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}{generating ? "Generating" : "Generate tests"}</Button>} />
    {error && <div className="mb-4 flex items-start gap-3 rounded-lg border border-red-400/25 bg-red-400/10 p-4 text-sm text-red-100"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
    {loading ? <Card><CardContent className="flex min-h-64 items-center justify-center gap-3 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading generator...</CardContent></Card> : !projectId ? <EmptyState title="No project selected" description="Create a project before generating test cases." /> : <div className="grid gap-4 xl:grid-cols-[0.95fr_1.05fr]"><Card><CardHeader><CardTitle>Source context</CardTitle></CardHeader><CardContent className="space-y-4"><label className="grid gap-1.5 text-sm text-muted-foreground">Project<select value={projectId} onChange={(event) => { setProjectId(event.target.value); persistSelectedProject(event.target.value); }} className="h-10 rounded-md border border-border bg-white/[0.04] px-3 text-sm text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20">{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label><div className="grid gap-4 md:grid-cols-2"><label className="grid gap-1.5 text-sm text-muted-foreground">Source name<Input value={sourceName} onChange={(event) => setSourceName(event.target.value)} /></label><label className="grid gap-1.5 text-sm text-muted-foreground">Target framework<select value={framework} onChange={(event) => setFramework(event.target.value)} className="h-10 rounded-md border border-border bg-white/[0.04] px-3 text-sm text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20"><option value="playwright">Playwright</option><option value="cypress">Cypress</option><option value="selenium">Selenium</option><option value="manual">Manual</option></select></label></div><label className="grid gap-1.5 text-sm text-muted-foreground">Requirement or user story<Textarea value={context} onChange={(event) => setContext(event.target.value)} /></label><div className="grid gap-3 md:grid-cols-2">{categories.map(([value, label]) => <label key={value} className="flex items-center gap-3 rounded-md border border-border bg-white/[0.03] p-3 text-sm"><input type="checkbox" checked={selectedCategories.includes(value)} onChange={() => toggleCategory(value)} className="h-4 w-4 accent-teal-400" />{label}</label>)}</div></CardContent></Card><Card><CardHeader><CardTitle>Generated draft cases</CardTitle></CardHeader><CardContent>{!result ? <EmptyState title="No generated cases" description="Provide real product context and generate a persisted test suite." /> : <div className="space-y-4"><p className="text-sm leading-6 text-muted-foreground">{result.analysis.output.summary ?? "Generation completed."}</p>{result.created_test_cases.map((testCase) => <div key={testCase.id} className="rounded-md border border-border bg-white/[0.03] p-4"><div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start"><div><p className="text-sm font-medium">{testCase.title}</p><div className="mt-2 flex flex-wrap gap-2"><Badge tone="cyan">{testCase.framework}</Badge><Badge tone="green">{testCase.category}</Badge><Badge tone="neutral">{testCase.priority}</Badge></div></div><FileCode2 className="h-4 w-4 shrink-0 text-primary" /></div>{testCase.code && <pre className="mt-4 overflow-x-auto rounded-md border border-border bg-[#050908] p-3 text-xs leading-6 text-teal-50">{testCase.code}</pre>}</div>)}</div>}</CardContent></Card></div>}
  </>;
}
