"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Workflow } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { apiBaseUrl, getStoredAuthSession, persistSelectedProject, readApiError } from "@/lib/auth-client";

type Project = { id: string; name: string };
type Pipeline = { id: string; name: string; definition: Record<string, unknown>; enabled: boolean; created_at: string; updated_at: string };

function countItems(definition: Record<string, unknown>, key: string) {
  const value = definition[key];
  return Array.isArray(value) ? value.length : null;
}

export default function WorkflowPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [pipelines, setPipelines] = useState<Pipeline[]>([]);
  const [name, setName] = useState("");
  const [definition, setDefinition] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const headers = useCallback(() => {
    const { accessToken, organizationId } = getStoredAuthSession();
    return accessToken && organizationId ? { accept: "application/json", authorization: `Bearer ${accessToken}`, "x-qautoai-organization-id": organizationId } : null;
  }, []);

  const loadPipelines = useCallback(async (id: string, requestHeaders: Record<string, string>) => {
    const response = await fetch(`${apiBaseUrl}/projects/${id}/workflow-pipelines`, { headers: requestHeaders });
    if (!response.ok) throw new Error(await readApiError(response));
    setPipelines((await response.json()) as Pipeline[]);
  }, []);

  useEffect(() => {
    async function load() {
      const requestHeaders = headers();
      if (!requestHeaders) {
        setError("Log in or sign up to manage workflow pipelines.");
        setLoading(false);
        return;
      }
      try {
        const response = await fetch(`${apiBaseUrl}/projects`, { headers: requestHeaders });
        if (!response.ok) throw new Error(await readApiError(response));
        const availableProjects = (await response.json()) as Project[];
        const selected = availableProjects.find((project) => project.id === localStorage.getItem("qautoai.projectId")) ?? availableProjects[0];
        setProjects(availableProjects);
        if (!selected) return;
        setProjectId(selected.id);
        persistSelectedProject(selected.id);
        await loadPipelines(selected.id, requestHeaders);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Unable to load workflow pipelines.");
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [headers, loadPipelines]);

  async function selectProject(nextProjectId: string) {
    const requestHeaders = headers();
    if (!requestHeaders) return;
    setProjectId(nextProjectId);
    persistSelectedProject(nextProjectId);
    setError(null);
    try {
      await loadPipelines(nextProjectId, requestHeaders);
    } catch (selectionError) {
      setError(selectionError instanceof Error ? selectionError.message : "Unable to load this project.");
    }
  }

  async function createPipeline() {
    const requestHeaders = headers();
    if (!requestHeaders || !projectId || !name.trim()) return;
    let parsedDefinition: Record<string, unknown> = {};
    if (definition.trim()) {
      try {
        const parsed = JSON.parse(definition) as unknown;
        if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") throw new Error();
        parsedDefinition = parsed as Record<string, unknown>;
      } catch {
        setError("Pipeline definition must be a JSON object.");
        return;
      }
    }
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const response = await fetch(`${apiBaseUrl}/projects/${projectId}/workflow-pipelines`, {
        method: "POST",
        headers: { ...requestHeaders, "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim(), definition: parsedDefinition, enabled })
      });
      if (!response.ok) throw new Error(await readApiError(response));
      const pipeline = (await response.json()) as Pipeline;
      setPipelines((current) => [pipeline, ...current]);
      setName("");
      setDefinition("");
      setEnabled(true);
      setSuccess(`${pipeline.name} was saved.`);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save this workflow pipeline.");
    } finally {
      setSaving(false);
    }
  }

  return <>
    <PageHeading eyebrow="Workflow pipelines" title="Persist QA pipeline definitions." description="Saved pipelines are ready for a queue-backed worker when execution automation is configured." />
    {error && <div className="mb-4 flex items-start gap-3 rounded-lg border border-red-400/25 bg-red-400/10 p-4 text-sm text-red-100"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
    {success && <div className="mb-4 flex items-start gap-3 rounded-lg border border-primary/25 bg-primary/10 p-4 text-sm text-primary"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />{success}</div>}
    {loading ? <Card><CardContent className="flex min-h-64 items-center justify-center gap-3 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading workflow pipelines...</CardContent></Card> : !projectId ? <EmptyState title="No project selected" description="Create a project before defining a QA pipeline." /> : <>
      <div className="grid gap-4 xl:grid-cols-[0.9fr_1.1fr]"><Card><CardHeader><CardTitle>Pipeline definition</CardTitle></CardHeader><CardContent className="space-y-4"><label className="grid gap-1.5 text-sm text-muted-foreground">Project<select value={projectId} onChange={(event) => void selectProject(event.target.value)} className="h-10 rounded-md border border-border bg-white/[0.04] px-3 text-sm text-foreground outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20">{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label><label className="grid gap-1.5 text-sm text-muted-foreground">Pipeline name<Input value={name} onChange={(event) => setName(event.target.value)} /></label><label className="grid gap-1.5 text-sm text-muted-foreground">Definition (JSON object)<Textarea value={definition} onChange={(event) => setDefinition(event.target.value)} /></label><label className="flex items-center gap-3 text-sm text-muted-foreground"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} className="h-4 w-4 accent-teal-400" />Enable pipeline</label><Button onClick={createPipeline} disabled={saving || !name.trim()}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Workflow className="h-4 w-4" />}{saving ? "Saving" : "Save pipeline"}</Button></CardContent></Card><Card><CardHeader><CardTitle>Saved pipelines</CardTitle></CardHeader><CardContent>{pipelines.length === 0 ? <EmptyState title="No saved pipelines" description="Save a pipeline definition to make it available to a connected execution worker." /> : <div className="space-y-3">{pipelines.map((pipeline) => <div key={pipeline.id} className="rounded-md border border-border bg-white/[0.03] p-4"><div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start"><div><p className="text-sm font-medium">{pipeline.name}</p><p className="mt-1 text-xs text-muted-foreground">Updated {new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(pipeline.updated_at))}</p></div><Badge tone={pipeline.enabled ? "green" : "neutral"}>{pipeline.enabled ? "Enabled" : "Disabled"}</Badge></div><div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">{countItems(pipeline.definition, "nodes") !== null && <span className="rounded-md border border-border px-2 py-1">{countItems(pipeline.definition, "nodes")} nodes</span>}{countItems(pipeline.definition, "edges") !== null && <span className="rounded-md border border-border px-2 py-1">{countItems(pipeline.definition, "edges")} edges</span>}<span className="rounded-md border border-border px-2 py-1 font-mono">{pipeline.id.slice(0, 8)}</span></div></div>)}</div>}</CardContent></Card></div>
    </>}
  </>;
}
