"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, CheckCircle2, FileSearch, Github, GitBranch, GitFork, Loader2, Route, Settings2, Trash2 } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { apiBaseUrl, getStoredAuthSession, persistSelectedProject, readApiError } from "@/lib/auth-client";

type Project = { id: string; name: string };
type Integration = {
  id: string;
  provider: string;
  enabled: boolean;
  config: { account_login?: string; avatar_url?: string; scopes?: string[] };
};
type GitHubRepository = { id: number; full_name: string; html_url: string; clone_url: string; default_branch: string; private: boolean };
type AttachedRepository = { id: string; project_id: string; provider: string; url: string; default_branch: string };
type GitHubBranch = { name: string; protected: boolean };
type GitHubAppStatus = {
  configured: boolean;
  installed: boolean;
  installation_id?: string | null;
  account_login?: string | null;
  account_type?: string | null;
  webhook_events_received: number;
  latest_webhook_event?: string | null;
  latest_webhook_at?: string | null;
};
type AnalysisOutput = {
  summary?: string;
  repository?: { id: string; url: string; full_name: string; branch: string };
  tree_truncated?: boolean;
  counts?: Record<string, number>;
  routes?: string[];
  components?: string[];
  api_endpoints?: Array<{ method: string; path: string; source: string }>;
  existing_tests?: string[];
  test_frameworks?: string[];
  recent_commits?: Array<{ sha: string; message: string; date?: string | null }>;
  open_pull_requests?: Array<{ number?: number | null; title: string; url?: string | null }>;
};
type RepositoryAnalysis = { id: string; output: AnalysisOutput; created_at: string };

export default function SettingsPage() {
  return (
    <Suspense fallback={<Card><CardContent className="flex min-h-64 items-center justify-center gap-3 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading organization settings...</CardContent></Card>}>
      <SettingsPageContent />
    </Suspense>
  );
}

function SettingsPageContent() {
  const searchParams = useSearchParams();
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [github, setGithub] = useState<Integration | null>(null);
  const [githubApp, setGithubApp] = useState<GitHubAppStatus | null>(null);
  const [githubRepositories, setGithubRepositories] = useState<GitHubRepository[]>([]);
  const [attachedRepositories, setAttachedRepositories] = useState<AttachedRepository[]>([]);
  const [repositoryName, setRepositoryName] = useState("");
  const [analysisRepositoryId, setAnalysisRepositoryId] = useState("");
  const [analysisBranch, setAnalysisBranch] = useState("");
  const [branches, setBranches] = useState<GitHubBranch[]>([]);
  const [analysis, setAnalysis] = useState<RepositoryAnalysis | null>(null);
  const [generatingTests, setGeneratingTests] = useState(true);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [installingGitHubApp, setInstallingGitHubApp] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [deletingProject, setDeletingProject] = useState(false);
  const [detachingRepositoryId, setDetachingRepositoryId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const authHeaders = useCallback(() => {
    const { accessToken, organizationId } = getStoredAuthSession();
    if (!accessToken || !organizationId) return null;
    return { accept: "application/json", authorization: `Bearer ${accessToken}`, "x-qautoai-organization-id": organizationId };
  }, []);

  const loadAttachedRepositories = useCallback(async (selectedProjectId: string, headers: Record<string, string>) => {
    const response = await fetch(`${apiBaseUrl}/projects/${selectedProjectId}/repositories`, { headers });
    if (!response.ok) throw new Error(await readApiError(response));
    const repositories = (await response.json()) as AttachedRepository[];
    setAttachedRepositories(repositories);
    return repositories;
  }, []);

  const loadGitHubRepositories = useCallback(async (headers: Record<string, string>) => {
    const response = await fetch(`${apiBaseUrl}/integrations/github/repositories`, { headers });
    if (!response.ok) throw new Error(await readApiError(response));
    const repositories = (await response.json()) as GitHubRepository[];
    setGithubRepositories(repositories);
    setRepositoryName((current) => current || repositories[0]?.full_name || "");
  }, []);

  const selectAnalysisRepository = useCallback(async (repository: AttachedRepository) => {
    const headers = authHeaders();
    if (!headers || !projectId) return;
    setAnalysisRepositoryId(repository.id);
    setAnalysisBranch(repository.default_branch);
    setAnalysis(null);
    setError(null);
    try {
      const [branchesResponse, analysisResponse] = await Promise.all([
        fetch(`${apiBaseUrl}/projects/${projectId}/repositories/${repository.id}/github/branches`, { headers }),
        fetch(`${apiBaseUrl}/projects/${projectId}/repositories/${repository.id}/analysis`, { headers })
      ]);
      if (!branchesResponse.ok) throw new Error(await readApiError(branchesResponse));
      if (!analysisResponse.ok) throw new Error(await readApiError(analysisResponse));
      const availableBranches = (await branchesResponse.json()) as GitHubBranch[];
      const latest = (await analysisResponse.json()) as { analysis: RepositoryAnalysis | null };
      setBranches(availableBranches);
      setAnalysisBranch((current) => availableBranches.some((branch) => branch.name === current) ? current : repository.default_branch);
      setAnalysis(latest.analysis);
    } catch (analysisError) {
      setError(analysisError instanceof Error ? analysisError.message : "Unable to load repository analysis options.");
    }
  }, [authHeaders, projectId]);

  useEffect(() => {
    const callbackResult = searchParams.get("github");
    if (callbackResult === "connected") setSuccess("GitHub connected successfully. Select a repository to attach it to a project.");
    if (callbackResult === "app-connected") setSuccess("GitHub App installed successfully. Select an allowed repository to attach it to a project.");
    if (callbackResult === "error") setError(searchParams.get("message") || "GitHub connection was not completed.");
  }, [searchParams]);

  useEffect(() => {
    async function load() {
      const headers = authHeaders();
      if (!headers) {
        setError("Log in or sign up to manage integrations.");
        setLoading(false);
        return;
      }
      try {
        const [projectsResponse, integrationsResponse, githubAppResponse] = await Promise.all([
          fetch(`${apiBaseUrl}/projects`, { headers }),
          fetch(`${apiBaseUrl}/integrations`, { headers }),
          fetch(`${apiBaseUrl}/integrations/github-app/status`, { headers })
        ]);
        if (!projectsResponse.ok) throw new Error(await readApiError(projectsResponse));
        if (!integrationsResponse.ok) throw new Error(await readApiError(integrationsResponse));
        if (!githubAppResponse.ok) throw new Error(await readApiError(githubAppResponse));
        const availableProjects = (await projectsResponse.json()) as Project[];
        const integrations = (await integrationsResponse.json()) as Integration[];
        const appStatus = (await githubAppResponse.json()) as GitHubAppStatus;
        const selectedProjectId = localStorage.getItem("qautoai.projectId");
        const selectedProject = availableProjects.find((project) => project.id === selectedProjectId) ?? availableProjects[0];
        const githubIntegration = integrations.find((integration) => integration.provider === "github" && integration.enabled) ?? null;
        setProjects(availableProjects);
        setGithub(githubIntegration);
        setGithubApp(appStatus);
        if (selectedProject) {
          setProjectId(selectedProject.id);
          persistSelectedProject(selectedProject.id);
          await loadAttachedRepositories(selectedProject.id, headers);
        }
        if (githubIntegration || appStatus.installed) await loadGitHubRepositories(headers);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Unable to load integration settings.");
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [authHeaders, loadAttachedRepositories, loadGitHubRepositories]);

  async function selectProject(nextProjectId: string) {
    const headers = authHeaders();
    if (!headers) return;
      setProjectId(nextProjectId);
      persistSelectedProject(nextProjectId);
      setError(null);
      setAnalysisRepositoryId("");
      setAnalysis(null);
      setBranches([]);
      try {
      await loadAttachedRepositories(nextProjectId, headers);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load project repositories.");
    }
  }

  async function connectGitHub() {
    const headers = authHeaders();
    if (!headers) {
      setError("Log in or sign up to connect GitHub.");
      return;
    }
    setConnecting(true);
    setError(null);
    try {
      const response = await fetch(`${apiBaseUrl}/integrations/github/authorize`, { headers });
      if (!response.ok) throw new Error(await readApiError(response));
      const { authorization_url } = (await response.json()) as { authorization_url: string };
      window.location.assign(authorization_url);
    } catch (connectError) {
      setError(connectError instanceof Error ? connectError.message : "Unable to start GitHub authorization.");
      setConnecting(false);
    }
  }

  async function installGitHubApp() {
    const headers = authHeaders();
    if (!headers) {
      setError("Log in or sign up to install the GitHub App.");
      return;
    }
    setInstallingGitHubApp(true);
    setError(null);
    try {
      const response = await fetch(`${apiBaseUrl}/integrations/github-app/installation-url`, { method: "POST", headers });
      if (!response.ok) throw new Error(await readApiError(response));
      const { installation_url } = (await response.json()) as { installation_url: string };
      window.location.assign(installation_url);
    } catch (installationError) {
      setError(installationError instanceof Error ? installationError.message : "Unable to start GitHub App installation.");
      setInstallingGitHubApp(false);
    }
  }

  async function attachRepository() {
    const headers = authHeaders();
    if (!headers || !projectId || !repositoryName) return;
    setAttaching(true);
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch(`${apiBaseUrl}/projects/${projectId}/repositories/github`, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ provider: "github", full_name: repositoryName })
      });
      if (!response.ok) throw new Error(await readApiError(response));
      const attachedRepository = (await response.json()) as AttachedRepository;
      await loadAttachedRepositories(projectId, headers);
      await selectAnalysisRepository(attachedRepository);
      setSuccess(`${repositoryName} is attached to the selected project.`);
    } catch (attachError) {
      setError(attachError instanceof Error ? attachError.message : "Unable to attach this repository.");
    } finally {
      setAttaching(false);
    }
  }

  async function deleteSelectedProject() {
    const headers = authHeaders();
    const project = projects.find((item) => item.id === projectId);
    if (!headers || !project || !window.confirm(`Delete ${project.name}? This permanently removes its QA data and attached repositories.`)) return;
    setDeletingProject(true);
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch(`${apiBaseUrl}/projects/${project.id}`, { method: "DELETE", headers });
      if (!response.ok) throw new Error(await readApiError(response));
      const remainingProjects = projects.filter((item) => item.id !== project.id);
      setProjects(remainingProjects);
      setAttachedRepositories([]);
      setAnalysisRepositoryId("");
      setAnalysisBranch("");
      setBranches([]);
      setAnalysis(null);
      if (remainingProjects[0]) {
        setProjectId(remainingProjects[0].id);
        persistSelectedProject(remainingProjects[0].id);
        await loadAttachedRepositories(remainingProjects[0].id, headers);
      } else {
        setProjectId("");
        localStorage.removeItem("qautoai.projectId");
      }
      setSuccess(`${project.name} was deleted.`);
    } catch (deletionError) {
      setError(deletionError instanceof Error ? deletionError.message : "Unable to delete this project.");
    } finally {
      setDeletingProject(false);
    }
  }

  async function detachRepository(repository: AttachedRepository) {
    const headers = authHeaders();
    if (!headers || !projectId || !window.confirm(`Detach ${repository.url} from this project? The GitHub repository will not be deleted.`)) return;
    setDetachingRepositoryId(repository.id);
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch(`${apiBaseUrl}/projects/${projectId}/repositories/${repository.id}`, { method: "DELETE", headers });
      if (!response.ok) throw new Error(await readApiError(response));
      setAttachedRepositories((current) => current.filter((item) => item.id !== repository.id));
      if (analysisRepositoryId === repository.id) {
        setAnalysisRepositoryId("");
        setAnalysisBranch("");
        setBranches([]);
        setAnalysis(null);
      }
      setSuccess(`${repository.url} was detached from this project.`);
    } catch (detachmentError) {
      setError(detachmentError instanceof Error ? detachmentError.message : "Unable to detach this repository.");
    } finally {
      setDetachingRepositoryId(null);
    }
  }

  async function runAnalysis() {
    const headers = authHeaders();
    if (!headers || !projectId || !analysisRepositoryId || !analysisBranch) return;
    setAnalyzing(true);
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch(`${apiBaseUrl}/projects/${projectId}/repositories/${analysisRepositoryId}/analysis`, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ branch: analysisBranch, generate_test_cases: generatingTests })
      });
      if (!response.ok) throw new Error(await readApiError(response));
      const result = (await response.json()) as { analysis: RepositoryAnalysis; created_test_cases: Array<{ id: string }> };
      setAnalysis(result.analysis);
      setSuccess(
        generatingTests
          ? `Repository indexed. ${result.created_test_cases.length} new draft test cases were created.`
          : "Repository indexed. Draft test generation was not requested."
      );
    } catch (analysisError) {
      setError(analysisError instanceof Error ? analysisError.message : "Unable to analyze this repository.");
    } finally {
      setAnalyzing(false);
    }
  }

  return (
    <>
      <PageHeading eyebrow="Organization settings" title="Connect source control to your QA project." description="Install the QAutoAI GitHub App to grant selected repository access and deliver provider events automatically. The OAuth option remains available for existing manual connections." />
      {error && <div className="mb-4 flex items-start gap-3 rounded-lg border border-red-400/25 bg-red-400/10 p-4 text-sm text-red-100"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
      {success && <div className="mb-4 flex items-start gap-3 rounded-lg border border-primary/25 bg-primary/10 p-4 text-sm text-primary"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />{success}</div>}
      {loading ? <Card><CardContent className="flex min-h-64 items-center justify-center gap-3 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading organization settings...</CardContent></Card> : <>
        <div className="grid gap-4 xl:grid-cols-[0.9fr_1.1fr]">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between"><CardTitle>GitHub</CardTitle><Badge tone={githubApp?.installed || github ? "green" : "neutral"}>{githubApp?.installed ? "App installed" : github ? "OAuth connected" : "Not connected"}</Badge></CardHeader>
            <CardContent>
              <div className="space-y-4">
                {githubApp?.installed ? <div className="flex items-center gap-3"><Github className="h-5 w-5 text-primary" /><div><p className="text-sm font-medium">GitHub App installed for {githubApp.account_login ?? "your GitHub account"}</p><p className="text-xs text-muted-foreground">{githubApp.webhook_events_received} verified webhook event{githubApp.webhook_events_received === 1 ? "" : "s"} received{githubApp.latest_webhook_event ? `. Latest: ${githubApp.latest_webhook_event}` : "."}</p></div></div> : <div><p className="text-sm leading-6 text-muted-foreground">Install the QAutoAI GitHub App, choose the repositories it can access, and let GitHub deliver signed events to QAutoAI.</p><Button className="mt-4" onClick={installGitHubApp} disabled={installingGitHubApp || !githubApp?.configured}>{installingGitHubApp ? <Loader2 className="h-4 w-4 animate-spin" /> : <Github className="h-4 w-4" />}{githubApp?.configured ? "Install GitHub App" : "GitHub App unavailable"}</Button>{githubApp && !githubApp.configured && <p className="mt-2 text-xs text-muted-foreground">A QAutoAI administrator must configure the GitHub App server credentials before installation is available.</p>}</div>}
                {github ? <div className="border-t border-border pt-4"><p className="text-xs text-muted-foreground">OAuth fallback connected as {github.config.account_login ?? "GitHub account"}. Credentials are encrypted on the QAutoAI API server.</p><Button className="mt-3" variant="secondary" onClick={connectGitHub} disabled={connecting}>{connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Settings2 className="h-4 w-4" />}Reconnect OAuth</Button></div> : <Button variant="secondary" onClick={connectGitHub} disabled={connecting}>{connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Settings2 className="h-4 w-4" />}Connect with OAuth</Button>}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-3"><CardTitle>Repository attachment</CardTitle>{projectId && <Button variant="danger" size="sm" onClick={() => void deleteSelectedProject()} disabled={deletingProject}>{deletingProject ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}{deletingProject ? "Deleting" : "Delete project"}</Button>}</CardHeader>
            <CardContent className="space-y-3">
              {projects.length === 0 ? <EmptyState title="No project available" description="Create a project from the website scanner or API testing screen before attaching a repository." /> : !github && !githubApp?.installed ? <p className="text-sm leading-6 text-muted-foreground">Install the GitHub App or connect GitHub OAuth before selecting a repository.</p> : <><select value={projectId} onChange={(event) => void selectProject(event.target.value)} aria-label="Project" className="h-10 w-full rounded-md border border-border bg-white/[0.04] px-3 text-sm text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20">{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select><div className="grid gap-3 md:grid-cols-[1fr_auto]"><select value={repositoryName} onChange={(event) => setRepositoryName(event.target.value)} aria-label="GitHub repository" className="h-10 min-w-0 rounded-md border border-border bg-white/[0.04] px-3 text-sm text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20">{githubRepositories.length === 0 ? <option value="">No accessible repositories</option> : githubRepositories.map((repository) => <option key={repository.id} value={repository.full_name}>{repository.full_name}{repository.private ? " (private)" : ""}</option>)}</select><Button onClick={attachRepository} disabled={attaching || !repositoryName}>{attaching ? <Loader2 className="h-4 w-4 animate-spin" /> : <GitFork className="h-4 w-4" />}Attach repository</Button></div></>}
            </CardContent>
          </Card>
        </div>
        <Card className="mt-4">
          <CardHeader className="flex flex-row items-center justify-between"><CardTitle>GitLab</CardTitle><Badge tone="neutral">Coming soon</Badge></CardHeader>
          <CardContent><p className="text-sm leading-6 text-muted-foreground">GitLab organization connection and repository selection will be enabled here after the provider rollout is opened to customers.</p></CardContent>
        </Card>
        <Card className="mt-4"><CardHeader><CardTitle>Attached repositories</CardTitle></CardHeader><CardContent>{!projectId ? <p className="text-sm text-muted-foreground">Select a project to view its repositories.</p> : attachedRepositories.length === 0 ? <p className="text-sm text-muted-foreground">No repository is attached to this project.</p> : <div className="space-y-3">{attachedRepositories.map((repository) => <div key={repository.id} className="flex flex-col justify-between gap-3 rounded-md border border-border bg-white/[0.03] p-3 md:flex-row md:items-center"><div className="min-w-0"><p className="break-all text-sm font-medium">{repository.url}</p><p className="mt-1 text-xs text-muted-foreground">Default branch: {repository.default_branch}</p></div><div className="flex items-center gap-2"><Badge tone="green">{repository.provider}</Badge><Link href="/repository-analysis" className="inline-flex h-8 shrink-0 items-center justify-center gap-2 rounded-md border border-border bg-white/[0.04] px-3 text-xs font-medium text-foreground transition hover:bg-white/[0.08]"><FileSearch className="h-4 w-4" />Analyze</Link><Button variant="danger" size="sm" onClick={() => void detachRepository(repository)} disabled={detachingRepositoryId === repository.id}>{detachingRepositoryId === repository.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}Detach</Button></div></div>)}</div>}</CardContent></Card>
        {/* Repository analysis moved to /repository-analysis.
        <Card className="mt-4">
          <CardHeader className="flex flex-row items-center justify-between"><CardTitle>Repository analysis</CardTitle>{analysis?.output.repository ? <Badge tone="green">Persisted</Badge> : <Badge tone="neutral">Not indexed</Badge>}</CardHeader>
          <CardContent className="space-y-4">
            {attachedRepositories.length === 0 ? <p className="text-sm text-muted-foreground">Attach a GitHub repository to start source indexing.</p> : <>
              <div className="grid gap-3 lg:grid-cols-[1fr_220px_auto]">
                <select value={analysisRepositoryId} onChange={(event) => { const repository = attachedRepositories.find((item) => item.id === event.target.value); if (repository) void selectAnalysisRepository(repository); }} aria-label="Repository to analyze" className="h-10 min-w-0 rounded-md border border-border bg-white/[0.04] px-3 text-sm text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20"><option value="">Select attached repository</option>{attachedRepositories.map((repository) => <option key={repository.id} value={repository.id}>{repository.url}</option>)}</select>
                <select value={analysisBranch} onChange={(event) => setAnalysisBranch(event.target.value)} disabled={!analysisRepositoryId} aria-label="Repository branch" className="h-10 min-w-0 rounded-md border border-border bg-white/[0.04] px-3 text-sm text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20"><option value="">Select branch</option>{branches.map((branch) => <option key={branch.name} value={branch.name}>{branch.name}{branch.protected ? " (protected)" : ""}</option>)}</select>
                <Button onClick={runAnalysis} disabled={analyzing || !analysisRepositoryId || !analysisBranch}>{analyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <GitBranch className="h-4 w-4" />}{analyzing ? "Indexing" : "Index repository"}</Button>
              </div>
              <label className="flex items-center gap-3 text-sm text-muted-foreground"><input type="checkbox" checked={generatingTests} onChange={(event) => setGeneratingTests(event.target.checked)} className="h-4 w-4 accent-teal-400" />Create new deduplicated draft test cases from detected routes and API endpoints</label>
              {!analysisRepositoryId ? <EmptyState title="Select a repository" description="Choose an attached GitHub repository to load branches and inspect its most recent persisted analysis." /> : !analysis ? <EmptyState title="No repository analysis yet" description="Index the selected branch to persist detected source structure, change context, and draft test cases." /> : <>
                <div className="rounded-md border border-border bg-white/[0.03] p-4"><p className="text-sm leading-6 text-muted-foreground">{analysis.output.summary ?? "Repository analysis completed."}</p>{analysis.output.tree_truncated && <p className="mt-2 text-xs text-amber-100">GitHub truncated the recursive tree response; counts reflect the available tree entries.</p>}</div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{Object.entries(analysis.output.counts ?? {}).map(([label, value]) => <div key={label} className="rounded-md border border-border bg-white/[0.03] p-3"><p className="text-2xl font-semibold">{value}</p><p className="mt-1 text-xs text-muted-foreground">{label.replace(/_/g, " ")}</p></div>)}</div>
                <div className="grid gap-4 xl:grid-cols-2"><div className="rounded-md border border-border bg-white/[0.03] p-4"><div className="flex items-center gap-2"><Route className="h-4 w-4 text-primary" /><h3 className="text-sm font-medium">Detected routes</h3></div>{analysis.output.routes?.length ? <div className="mt-3 flex flex-wrap gap-2">{analysis.output.routes.map((route) => <Badge key={route} tone="cyan">{route}</Badge>)}</div> : <p className="mt-3 text-sm text-muted-foreground">No application routes were detected.</p>}</div><div className="rounded-md border border-border bg-white/[0.03] p-4"><div className="flex items-center gap-2"><GitFork className="h-4 w-4 text-primary" /><h3 className="text-sm font-medium">Detected API endpoints</h3></div>{analysis.output.api_endpoints?.length ? <div className="mt-3 space-y-2">{analysis.output.api_endpoints.map((endpoint) => <p key={`${endpoint.method}-${endpoint.path}-${endpoint.source}`} className="break-all text-sm text-muted-foreground"><span className="font-medium text-foreground">{endpoint.method}</span> {endpoint.path}</p>)}</div> : <p className="mt-3 text-sm text-muted-foreground">No API endpoints were detected from indexed source files.</p>}</div></div>
                <div className="grid gap-4 xl:grid-cols-3"><div className="rounded-md border border-border bg-white/[0.03] p-4"><h3 className="text-sm font-medium">Existing tests</h3><p className="mt-2 text-sm text-muted-foreground">{analysis.output.existing_tests?.length ? analysis.output.existing_tests.join(", ") : "No test files detected."}</p><p className="mt-3 text-xs text-muted-foreground">Frameworks: {analysis.output.test_frameworks?.length ? analysis.output.test_frameworks.join(", ") : "none detected"}</p></div><div className="rounded-md border border-border bg-white/[0.03] p-4"><h3 className="text-sm font-medium">Recent commits</h3>{analysis.output.recent_commits?.length ? <div className="mt-2 space-y-2">{analysis.output.recent_commits.slice(0, 5).map((commit) => <p key={commit.sha} className="text-sm text-muted-foreground"><span className="font-mono text-xs text-primary">{commit.sha}</span> {commit.message}</p>)}</div> : <p className="mt-2 text-sm text-muted-foreground">No commits returned.</p>}</div><div className="rounded-md border border-border bg-white/[0.03] p-4"><h3 className="text-sm font-medium">Open pull requests</h3>{analysis.output.open_pull_requests?.length ? <div className="mt-2 space-y-2">{analysis.output.open_pull_requests.slice(0, 5).map((pullRequest) => <p key={pullRequest.number ?? pullRequest.title} className="text-sm text-muted-foreground">#{pullRequest.number ?? "-"} {pullRequest.title}</p>)}</div> : <p className="mt-2 text-sm text-muted-foreground">No open pull requests returned.</p>}</div></div>
              </>}
            </>}
          </CardContent>
        </Card> */}
      </>}
    </>
  );
}
