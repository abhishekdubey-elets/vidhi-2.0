"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, FileSearch, GitBranch, GitFork, Loader2, Route } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { apiBaseUrl, getStoredAuthSession, persistSelectedProject, readApiError } from "@/lib/auth-client";

type Project = { id: string; name: string };
type Repository = { id: string; project_id: string; provider: string; url: string; default_branch: string };
type Branch = { name: string; protected: boolean };
type AnalysisOutput = {
  summary?: string;
  tree_truncated?: boolean;
  counts?: Record<string, number>;
  routes?: string[];
  api_endpoints?: Array<{ method: string; path: string; source: string }>;
  existing_tests?: string[];
  test_frameworks?: string[];
  recent_commits?: Array<{ sha: string; message: string }>;
  open_pull_requests?: Array<{ number?: number | null; title: string }>;
};
type RepositoryAnalysis = { id: string; output: AnalysisOutput; created_at: string };

export default function RepositoryAnalysisPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [repositoryId, setRepositoryId] = useState("");
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branch, setBranch] = useState("");
  const [analysis, setAnalysis] = useState<RepositoryAnalysis | null>(null);
  const [generateTests, setGenerateTests] = useState(true);
  const [loading, setLoading] = useState(true);
  const [indexing, setIndexing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const authHeaders = useCallback(() => {
    const { accessToken, organizationId } = getStoredAuthSession();
    if (!accessToken || !organizationId) return null;
    return { accept: "application/json", authorization: `Bearer ${accessToken}`, "x-qautoai-organization-id": organizationId };
  }, []);

  const loadRepositoryContext = useCallback(async (selectedProjectId: string, selectedRepository: Repository, headers: Record<string, string>) => {
    setRepositoryId(selectedRepository.id);
    setBranch(selectedRepository.default_branch);
    setAnalysis(null);
    const [branchesResponse, analysisResponse] = await Promise.all([
      fetch(`${apiBaseUrl}/projects/${selectedProjectId}/repositories/${selectedRepository.id}/github/branches`, { headers }),
      fetch(`${apiBaseUrl}/projects/${selectedProjectId}/repositories/${selectedRepository.id}/analysis`, { headers })
    ]);
    if (!branchesResponse.ok) throw new Error(await readApiError(branchesResponse));
    if (!analysisResponse.ok) throw new Error(await readApiError(analysisResponse));
    const availableBranches = (await branchesResponse.json()) as Branch[];
    const latest = (await analysisResponse.json()) as { analysis: RepositoryAnalysis | null };
    setBranches(availableBranches);
    setBranch(availableBranches.some((item) => item.name === selectedRepository.default_branch) ? selectedRepository.default_branch : availableBranches[0]?.name ?? "");
    setAnalysis(latest.analysis);
  }, []);

  const loadProjectRepositories = useCallback(async (selectedProjectId: string, headers: Record<string, string>) => {
    const response = await fetch(`${apiBaseUrl}/projects/${selectedProjectId}/repositories`, { headers });
    if (!response.ok) throw new Error(await readApiError(response));
    const attached = ((await response.json()) as Repository[]).filter((repository) => repository.provider === "github");
    setRepositories(attached);
    setRepositoryId("");
    setBranches([]);
    setBranch("");
    setAnalysis(null);
    return attached;
  }, []);

  useEffect(() => {
    async function load() {
      const headers = authHeaders();
      if (!headers) {
        setError("Log in or sign up to analyze a repository.");
        setLoading(false);
        return;
      }
      try {
        const response = await fetch(`${apiBaseUrl}/projects`, { headers });
        if (!response.ok) throw new Error(await readApiError(response));
        const availableProjects = (await response.json()) as Project[];
        const savedProjectId = localStorage.getItem("qautoai.projectId");
        const selectedProject = availableProjects.find((project) => project.id === savedProjectId) ?? availableProjects[0];
        setProjects(availableProjects);
        if (!selectedProject) return;
        setProjectId(selectedProject.id);
        persistSelectedProject(selectedProject.id);
        const attached = await loadProjectRepositories(selectedProject.id, headers);
        const savedRepositoryId = localStorage.getItem("qautoai.repositoryAnalysisId");
        const selectedRepository = attached.find((repository) => repository.id === savedRepositoryId) ?? attached[0];
        if (selectedRepository) await loadRepositoryContext(selectedProject.id, selectedRepository, headers);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Unable to load repository analysis.");
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [authHeaders, loadProjectRepositories, loadRepositoryContext]);

  async function selectProject(nextProjectId: string) {
    const headers = authHeaders();
    if (!headers) return;
    setError(null);
    setProjectId(nextProjectId);
    persistSelectedProject(nextProjectId);
    try {
      const attached = await loadProjectRepositories(nextProjectId, headers);
      if (attached[0]) await loadRepositoryContext(nextProjectId, attached[0], headers);
    } catch (selectionError) {
      setError(selectionError instanceof Error ? selectionError.message : "Unable to load this project.");
    }
  }

  async function selectRepository(nextRepositoryId: string) {
    const headers = authHeaders();
    const repository = repositories.find((item) => item.id === nextRepositoryId);
    if (!headers || !projectId || !repository) return;
    setError(null);
    localStorage.setItem("qautoai.repositoryAnalysisId", repository.id);
    try {
      await loadRepositoryContext(projectId, repository, headers);
    } catch (selectionError) {
      setError(selectionError instanceof Error ? selectionError.message : "Unable to load this repository.");
    }
  }

  async function indexRepository() {
    const headers = authHeaders();
    if (!headers || !projectId || !repositoryId || !branch) return;
    setIndexing(true);
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch(`${apiBaseUrl}/projects/${projectId}/repositories/${repositoryId}/analysis`, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ branch, generate_test_cases: generateTests })
      });
      if (!response.ok) throw new Error(await readApiError(response));
      const result = (await response.json()) as { analysis: RepositoryAnalysis; created_test_cases: Array<{ id: string }> };
      setAnalysis(result.analysis);
      setSuccess(generateTests ? `Repository indexed. ${result.created_test_cases.length} new draft test cases were created.` : "Repository indexed without creating draft test cases.");
    } catch (indexError) {
      setError(indexError instanceof Error ? indexError.message : "Unable to index this repository.");
    } finally {
      setIndexing(false);
    }
  }

  return <>
    <PageHeading eyebrow="Repository analysis" title="Inspect source structure and generate coverage from a real repository." description="Choose an attached GitHub repository and branch to index its current source tree." />
    {error && <div className="mb-4 flex items-start gap-3 rounded-lg border border-red-400/25 bg-red-400/10 p-4 text-sm text-red-100"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
    {success && <div className="mb-4 flex items-start gap-3 rounded-lg border border-primary/25 bg-primary/10 p-4 text-sm text-primary"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />{success}</div>}
    {loading ? <Card><CardContent className="flex min-h-64 items-center justify-center gap-3 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading repository analysis...</CardContent></Card> : !projectId ? <EmptyState title="No project selected" description="Create a project and attach a GitHub repository from Settings before starting analysis." /> : repositories.length === 0 ? <EmptyState title="No attached GitHub repository" description="Attach a repository in Settings before starting source analysis." /> : <>
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_220px_auto]">
        <label className="grid gap-1.5 text-sm text-muted-foreground">Project<select value={projectId} onChange={(event) => void selectProject(event.target.value)} className="h-10 min-w-0 rounded-md border border-border bg-white/[0.04] px-3 text-sm text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20">{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>
        <label className="grid gap-1.5 text-sm text-muted-foreground">Repository<select value={repositoryId} onChange={(event) => void selectRepository(event.target.value)} className="h-10 min-w-0 rounded-md border border-border bg-white/[0.04] px-3 text-sm text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20">{repositories.map((repository) => <option key={repository.id} value={repository.id}>{repository.url}</option>)}</select></label>
        <label className="grid gap-1.5 text-sm text-muted-foreground">Branch<select value={branch} onChange={(event) => setBranch(event.target.value)} className="h-10 min-w-0 rounded-md border border-border bg-white/[0.04] px-3 text-sm text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20">{branches.map((item) => <option key={item.name} value={item.name}>{item.name}{item.protected ? " (protected)" : ""}</option>)}</select></label>
        <Button className="self-end" onClick={indexRepository} disabled={indexing || !repositoryId || !branch}>{indexing ? <Loader2 className="h-4 w-4 animate-spin" /> : <GitBranch className="h-4 w-4" />}{indexing ? "Indexing" : "Index repository"}</Button>
      </div>
      <label className="mt-4 flex items-center gap-3 text-sm text-muted-foreground"><input type="checkbox" checked={generateTests} onChange={(event) => setGenerateTests(event.target.checked)} className="h-4 w-4 accent-teal-400" />Create new deduplicated draft test cases from detected routes and API endpoints</label>
      {!analysis ? <div className="mt-4"><EmptyState title="No repository analysis yet" description="Index the selected branch to persist its detected source structure and coverage candidates." /></div> : <div className="mt-4 space-y-4">
        <Card><CardHeader className="flex flex-row items-center justify-between"><CardTitle>Latest analysis</CardTitle><Badge tone="green">Persisted</Badge></CardHeader><CardContent><p className="text-sm leading-6 text-muted-foreground">{analysis.output.summary ?? "Repository analysis completed."}</p>{analysis.output.tree_truncated && <p className="mt-2 text-xs text-amber-100">GitHub truncated the source tree response; results use the files returned by GitHub.</p>}</CardContent></Card>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Object.entries(analysis.output.counts ?? {}).map(([label, value]) => <Card key={label}><CardContent className="p-4"><p className="text-2xl font-semibold">{value}</p><p className="mt-1 text-xs text-muted-foreground">{label.replace(/_/g, " ")}</p></CardContent></Card>)}</div>
        <div className="grid gap-4 xl:grid-cols-2"><Card><CardHeader><CardTitle className="flex items-center gap-2"><Route className="h-4 w-4 text-primary" />Detected routes</CardTitle></CardHeader><CardContent>{analysis.output.routes?.length ? <div className="flex flex-wrap gap-2">{analysis.output.routes.map((route) => <Badge key={route} tone="cyan">{route}</Badge>)}</div> : <p className="text-sm text-muted-foreground">No supported client or file-based routes were found on this indexed branch.</p>}</CardContent></Card><Card><CardHeader><CardTitle className="flex items-center gap-2"><GitFork className="h-4 w-4 text-primary" />Detected API endpoints</CardTitle></CardHeader><CardContent>{analysis.output.api_endpoints?.length ? <div className="space-y-2">{analysis.output.api_endpoints.map((endpoint) => <p key={`${endpoint.method}-${endpoint.path}-${endpoint.source}`} className="break-all text-sm text-muted-foreground"><span className="font-medium text-foreground">{endpoint.method}</span> {endpoint.path}</p>)}</div> : <p className="text-sm text-muted-foreground">No API endpoint declarations were found.</p>}</CardContent></Card></div>
        <div className="grid gap-4 xl:grid-cols-3"><Card><CardHeader><CardTitle>Existing tests</CardTitle></CardHeader><CardContent><p className="text-sm text-muted-foreground">{analysis.output.existing_tests?.length ? analysis.output.existing_tests.join(", ") : "No test files detected."}</p><p className="mt-3 text-xs text-muted-foreground">Frameworks: {analysis.output.test_frameworks?.length ? analysis.output.test_frameworks.join(", ") : "none detected"}</p></CardContent></Card><Card><CardHeader><CardTitle>Recent commits</CardTitle></CardHeader><CardContent>{analysis.output.recent_commits?.length ? <div className="space-y-2">{analysis.output.recent_commits.slice(0, 5).map((commit) => <p key={commit.sha} className="text-sm text-muted-foreground"><span className="font-mono text-xs text-primary">{commit.sha}</span> {commit.message}</p>)}</div> : <p className="text-sm text-muted-foreground">No commits returned.</p>}</CardContent></Card><Card><CardHeader><CardTitle>Open pull requests</CardTitle></CardHeader><CardContent>{analysis.output.open_pull_requests?.length ? <div className="space-y-2">{analysis.output.open_pull_requests.slice(0, 5).map((pullRequest) => <p key={pullRequest.number ?? pullRequest.title} className="text-sm text-muted-foreground">#{pullRequest.number ?? "-"} {pullRequest.title}</p>)}</div> : <p className="text-sm text-muted-foreground">No open pull requests returned.</p>}</CardContent></Card></div>
      </div>}
    </>}
  </>;
}
