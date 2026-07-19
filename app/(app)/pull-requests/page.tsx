"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ExternalLink, FolderPlus, GitFork, GitPullRequest, Loader2, RefreshCw } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { apiBaseUrl, getStoredAuthSession, persistSelectedProject, readApiError } from "@/lib/auth-client";

type Project = { id: string; name: string };
type AttachedRepository = { id: string; project_id: string; provider: string; url: string; default_branch: string };
type GitHubRepository = { id: number; full_name: string; private: boolean };
type PullRequest = {
  repository_id: string;
  repository_url: string;
  number: number;
  title: string;
  url: string;
  state: string;
  draft: boolean;
  author?: string | null;
  base_branch?: string | null;
  head_branch?: string | null;
  updated_at?: string | null;
  created_at?: string | null;
};

function repositoryName(url: string) {
  return url.replace(/^https:\/\/github\.com\//, "").replace(/\.git$/, "");
}

function formatDate(value?: string | null) {
  if (!value) return "Unknown update time";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export default function PullRequestsPage() {
  const [projectId, setProjectId] = useState<string | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [repositories, setRepositories] = useState<AttachedRepository[]>([]);
  const [repositoryId, setRepositoryId] = useState("");
  const [githubRepositories, setGitHubRepositories] = useState<GitHubRepository[]>([]);
  const [repositoryToAttach, setRepositoryToAttach] = useState("");
  const [newProjectName, setNewProjectName] = useState("");
  const [pullRequests, setPullRequests] = useState<PullRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [creatingProject, setCreatingProject] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const authHeaders = useCallback(() => {
    const { accessToken, organizationId } = getStoredAuthSession();
    if (!accessToken || !organizationId) return null;
    return { accept: "application/json", authorization: `Bearer ${accessToken}`, "x-qautoai-organization-id": organizationId };
  }, []);

  const loadRepositories = useCallback(async (id: string, headers: Record<string, string>) => {
    const response = await fetch(`${apiBaseUrl}/projects/${id}/repositories`, { headers });
    if (!response.ok) throw new Error(await readApiError(response));
    const attachedRepositories = (await response.json()) as AttachedRepository[];
    setRepositories(attachedRepositories.filter((repository) => repository.provider === "github"));
    return attachedRepositories.filter((repository) => repository.provider === "github");
  }, []);

  const loadGitHubRepositories = useCallback(async (headers: Record<string, string>) => {
    const response = await fetch(`${apiBaseUrl}/integrations/github/repositories`, { headers });
    if (!response.ok) throw new Error(await readApiError(response));
    const availableRepositories = (await response.json()) as GitHubRepository[];
    setGitHubRepositories(availableRepositories);
    setRepositoryToAttach((current) => current || availableRepositories[0]?.full_name || "");
  }, []);

  const loadPullRequests = useCallback(async (id: string, headers: Record<string, string>, selectedRepositoryId = "") => {
    const query = selectedRepositoryId ? `?repository_id=${encodeURIComponent(selectedRepositoryId)}` : "";
    const response = await fetch(`${apiBaseUrl}/projects/${id}/github/pull-requests${query}`, { headers });
    if (!response.ok) throw new Error(await readApiError(response));
    setPullRequests((await response.json()) as PullRequest[]);
  }, []);

  useEffect(() => {
    async function load() {
      const headers = authHeaders();
      if (!headers) {
        setError("Log in or sign up to monitor pull requests.");
        setLoading(false);
        return;
      }
      try {
        const response = await fetch(`${apiBaseUrl}/projects`, { headers });
        if (!response.ok) throw new Error(await readApiError(response));
        const projects = (await response.json()) as Project[];
        const savedProjectId = localStorage.getItem("qautoai.projectId");
        const project = projects.find((item) => item.id === savedProjectId) ?? projects[0];
        setProjects(projects);
        if (!project) return;
        persistSelectedProject(project.id);
        setProjectId(project.id);
        const attachedRepositories = await loadRepositories(project.id, headers);
        await loadGitHubRepositories(headers);
        const savedRepositoryId = localStorage.getItem("qautoai.pullRequestRepositoryId") ?? "";
        const selectedRepositoryId = attachedRepositories.some((repository) => repository.id === savedRepositoryId) ? savedRepositoryId : "";
        setRepositoryId(selectedRepositoryId);
        await loadPullRequests(project.id, headers, selectedRepositoryId);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Unable to load pull requests.");
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [authHeaders, loadGitHubRepositories, loadPullRequests, loadRepositories]);

  async function selectProject(nextProjectId: string) {
    const headers = authHeaders();
    if (!headers) return;
    setRefreshing(true);
    setError(null);
    setProjectId(nextProjectId);
    persistSelectedProject(nextProjectId);
    try {
      await loadRepositories(nextProjectId, headers);
      await loadGitHubRepositories(headers);
      setRepositoryId("");
      localStorage.removeItem("qautoai.pullRequestRepositoryId");
      await loadPullRequests(nextProjectId, headers);
    } catch (selectionError) {
      setError(selectionError instanceof Error ? selectionError.message : "Unable to load this project.");
    } finally {
      setRefreshing(false);
    }
  }

  async function selectRepository(nextRepositoryId: string) {
    const headers = authHeaders();
    if (!headers || !projectId) return;
    setRefreshing(true);
    setError(null);
    setRepositoryId(nextRepositoryId);
    if (nextRepositoryId) localStorage.setItem("qautoai.pullRequestRepositoryId", nextRepositoryId);
    else localStorage.removeItem("qautoai.pullRequestRepositoryId");
    try {
      await loadPullRequests(projectId, headers, nextRepositoryId);
    } catch (selectionError) {
      setError(selectionError instanceof Error ? selectionError.message : "Unable to load this repository.");
    } finally {
      setRefreshing(false);
    }
  }

  async function createProject() {
    const headers = authHeaders();
    const name = newProjectName.trim();
    if (!headers || !name) return;
    setCreatingProject(true);
    setError(null);
    try {
      const response = await fetch(`${apiBaseUrl}/projects`, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ name })
      });
      if (!response.ok) throw new Error(await readApiError(response));
      const project = (await response.json()) as Project;
      setProjects((current) => [project, ...current]);
      setProjectId(project.id);
      setNewProjectName("");
      persistSelectedProject(project.id);
      await Promise.all([loadRepositories(project.id, headers), loadGitHubRepositories(headers)]);
      setPullRequests([]);
    } catch (creationError) {
      setError(creationError instanceof Error ? creationError.message : "Unable to create this project.");
    } finally {
      setCreatingProject(false);
    }
  }

  async function attachRepository() {
    const headers = authHeaders();
    if (!headers || !projectId || !repositoryToAttach) return;
    setAttaching(true);
    setError(null);
    try {
      const response = await fetch(`${apiBaseUrl}/projects/${projectId}/repositories/github`, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ provider: "github", full_name: repositoryToAttach })
      });
      if (!response.ok) throw new Error(await readApiError(response));
      const attachedRepository = (await response.json()) as AttachedRepository;
      await loadRepositories(projectId, headers);
      setRepositoryId(attachedRepository.id);
      localStorage.setItem("qautoai.pullRequestRepositoryId", attachedRepository.id);
      await loadPullRequests(projectId, headers, attachedRepository.id);
    } catch (attachmentError) {
      setError(attachmentError instanceof Error ? attachmentError.message : "Unable to attach this repository.");
    } finally {
      setAttaching(false);
    }
  }

  async function refresh() {
    const headers = authHeaders();
    if (!headers || !projectId) return;
    setRefreshing(true);
    setError(null);
    try {
      await loadPullRequests(projectId, headers, repositoryId);
    } catch (refreshError) {
      setError(refreshError instanceof Error ? refreshError.message : "Unable to refresh pull requests.");
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="Pull request monitoring"
        title="Review live open pull requests for your project."
        description="QAutoAI reads open pull requests from GitHub for repositories attached to the selected project. Refresh to retrieve the latest provider state."
        action={<Button onClick={refresh} disabled={loading || refreshing || !projectId}>{refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}{refreshing ? "Refreshing" : "Refresh"}</Button>}
      />
      {!loading && !projectId && <Card className="mb-6"><CardHeader><CardTitle>Create a project</CardTitle></CardHeader><CardContent className="flex flex-col gap-3 md:flex-row"><input value={newProjectName} onChange={(event) => setNewProjectName(event.target.value)} placeholder="Project name" className="h-10 min-w-0 flex-1 rounded-md border border-border bg-white/[0.04] px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/60 focus:ring-2 focus:ring-primary/20" /><Button onClick={createProject} disabled={creatingProject || !newProjectName.trim()}>{creatingProject ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderPlus className="h-4 w-4" />}{creatingProject ? "Creating" : "Create project"}</Button></CardContent></Card>}
      {!loading && projectId && <div className="mb-6 space-y-3">
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <label className="grid gap-1.5 text-sm text-muted-foreground">Project
          <select value={projectId} onChange={(event) => void selectProject(event.target.value)} disabled={refreshing} className="h-10 min-w-0 rounded-md border border-border bg-white/[0.04] px-3 text-sm text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20">
            {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
        </label>
        <label className="grid gap-1.5 text-sm text-muted-foreground">Repository from GitHub
          <select value={repositoryToAttach} onChange={(event) => setRepositoryToAttach(event.target.value)} disabled={refreshing || githubRepositories.length === 0} className="h-10 min-w-0 rounded-md border border-border bg-white/[0.04] px-3 text-sm text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20">
            <option value="">{githubRepositories.length === 0 ? "No repositories returned by GitHub" : "Select repository"}</option>
            {githubRepositories.map((repository) => <option key={repository.id} value={repository.full_name}>{repository.full_name}{repository.private ? " (private)" : ""}</option>)}
          </select>
        </label>
        <Button className="self-end" onClick={attachRepository} disabled={attaching || refreshing || !repositoryToAttach}>{attaching ? <Loader2 className="h-4 w-4 animate-spin" /> : <GitFork className="h-4 w-4" />}{attaching ? "Attaching" : "Attach repository"}</Button>
        </div>
        <label className="grid max-w-xl gap-1.5 text-sm text-muted-foreground">Monitoring scope
          <select value={repositoryId} onChange={(event) => void selectRepository(event.target.value)} disabled={refreshing || repositories.length === 0} className="h-10 min-w-0 rounded-md border border-border bg-white/[0.04] px-3 text-sm text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20">
            <option value="">{repositories.length === 0 ? "Attach a GitHub repository above" : "All attached repositories"}</option>
            {repositories.map((repository) => <option key={repository.id} value={repository.id}>{repositoryName(repository.url)}</option>)}
          </select>
        </label>
      </div>}
      {error && <div className="mb-4 flex items-start gap-3 rounded-lg border border-red-400/25 bg-red-400/10 p-4 text-sm text-red-100"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
      {loading ? <Card><CardContent className="flex min-h-64 items-center justify-center gap-3 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading pull requests...</CardContent></Card> : !projectId ? <EmptyState title="No project selected" description="Attach a GitHub repository to a project from Settings before monitoring pull requests." /> : pullRequests.length === 0 ? <EmptyState title="No open pull requests" description="The selected project has no open pull requests across its attached GitHub repositories." /> : <div className="space-y-4">{pullRequests.map((pullRequest) => <Card key={`${pullRequest.repository_id}-${pullRequest.number}`}><CardHeader className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between"><div className="min-w-0"><div className="flex items-center gap-2"><GitPullRequest className="h-4 w-4 text-primary" /><Badge tone={pullRequest.draft ? "amber" : "green"}>{pullRequest.draft ? "Draft" : pullRequest.state}</Badge></div><h2 className="mt-3 break-words text-base font-semibold">#{pullRequest.number} {pullRequest.title}</h2><p className="mt-2 break-all text-sm text-muted-foreground">{repositoryName(pullRequest.repository_url)}</p></div><a href={pullRequest.url} target="_blank" rel="noreferrer" className="inline-flex h-9 shrink-0 items-center gap-2 rounded-md border border-border bg-white/[0.04] px-3 text-xs font-medium transition hover:bg-white/[0.08]"><ExternalLink className="h-4 w-4" />Open in GitHub</a></CardHeader><CardContent className="grid gap-3 text-sm text-muted-foreground md:grid-cols-3"><div><span className="block text-xs uppercase tracking-wide text-muted-foreground">Branches</span><p className="mt-1 break-all">{pullRequest.head_branch ?? "-"} to {pullRequest.base_branch ?? "-"}</p></div><div><span className="block text-xs uppercase tracking-wide text-muted-foreground">Author</span><p className="mt-1">{pullRequest.author ?? "Unknown"}</p></div><div><span className="block text-xs uppercase tracking-wide text-muted-foreground">Updated</span><p className="mt-1">{formatDate(pullRequest.updated_at ?? pullRequest.created_at)}</p></div></CardContent></Card>)}</div>}
    </>
  );
}
