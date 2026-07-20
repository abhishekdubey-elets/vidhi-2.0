"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { History, Info, Layers, Loader2, Save, Sparkles, Workflow } from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { invalidate, useMutation, useQuery } from "@/hooks/use-query";
import { createWorkflowPipeline, keys, listWorkflowPipelines } from "@/lib/api/endpoints";
import { errorMessage } from "@/lib/api/client";
import type { WorkflowPipeline } from "@/lib/api/types";
import {
  parseDefinition,
  serializeDefinition,
  TEMPLATES,
  type PipelineDefinition
} from "@/components/workflow/definition";
import { DataState, isBlocked } from "@/components/data-state";
import { PageHeading } from "@/components/page-heading";
import { EmptyState, ErrorBanner } from "@/components/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Switch } from "@/components/ui/input";
import { SkeletonList } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { formatNumber, formatRelativeTime } from "@/lib/format";

/** React Flow is heavy and only needed on this screen — load it on demand. */
const WorkflowCanvas = dynamic(
  () => import("@/components/workflow/workflow-canvas").then((mod) => mod.WorkflowCanvas),
  {
    ssr: false,
    loading: () => (
      <div className="grid h-[520px] place-items-center rounded-lg border border-border bg-surface-2">
        <div className="flex flex-col items-center gap-2.5 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" aria-hidden />
          <p className="text-xs">Loading editor…</p>
        </div>
      </div>
    )
  }
);

const EMPTY_DEFINITION: PipelineDefinition = { nodes: [], edges: [] };

/**
 * Workflow builder.
 *
 * The API has no update route for pipelines, so saving always creates a new
 * record. Pipelines sharing a name are therefore presented as versions of one
 * workflow — a description of how the backend actually behaves, not a
 * simulated version history.
 */
export default function WorkflowPage() {
  const { authenticated, projectId, isLoading: workspaceLoading, canWrite } = useWorkspace();
  const toast = useToast();

  const [name, setName] = React.useState("");
  const [enabled, setEnabled] = React.useState(true);
  const [draft, setDraft] = React.useState<PipelineDefinition>(EMPTY_DEFINITION);
  const [loaded, setLoaded] = React.useState<PipelineDefinition>(EMPTY_DEFINITION);

  const pipelines = useQuery<WorkflowPipeline[]>(
    projectId ? keys.pipelines(projectId) : null,
    () => listWorkflowPipelines(projectId!),
    { enabled: Boolean(projectId) }
  );

  const rows = React.useMemo(() => pipelines.data ?? [], [pipelines.data]);

  /** Grouped by name — each group is the version history for one workflow. */
  const versionGroups = React.useMemo(() => {
    const map = new Map<string, WorkflowPipeline[]>();
    rows.forEach((pipeline) => {
      map.set(pipeline.name, [...(map.get(pipeline.name) ?? []), pipeline]);
    });
    return Array.from(map.entries())
      .map(([groupName, versions]) => ({
        name: groupName,
        versions: [...versions].sort(
          (left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime()
        )
      }))
      .sort(
        (left, right) =>
          new Date(right.versions[0].created_at).getTime() -
          new Date(left.versions[0].created_at).getTime()
      );
  }, [rows]);

  const save = useMutation(createWorkflowPipeline);

  async function onSave() {
    if (!projectId || !name.trim()) return;

    const existingVersions =
      versionGroups.find((group) => group.name === name.trim())?.versions.length ?? 0;

    const result = await save.mutate(projectId, {
      name: name.trim(),
      definition: serializeDefinition(draft),
      enabled
    });
    if (!result) return;

    invalidate(keys.pipelines(projectId));
    toast.success(
      existingVersions > 0
        ? `Saved version ${existingVersions + 1} of ${result.name}`
        : `${result.name} saved`,
      `${draft.nodes.length} blocks and ${draft.edges.length} connections.`
    );
  }

  function loadPipeline(pipeline: WorkflowPipeline) {
    const parsed = parseDefinition(pipeline.definition);
    setLoaded(parsed);
    setDraft(parsed);
    setName(pipeline.name);
    setEnabled(pipeline.enabled);
    toast.info(`Loaded ${pipeline.name}`, "Saving will create a new version.");
  }

  function loadTemplate(template: (typeof TEMPLATES)[number]) {
    // Clone: TEMPLATES entries are module-level constants, so re-loading the
    // same template would pass an identical reference, React would bail out of
    // the state update, and the canvas would keep the user's edits while
    // `draft` silently reset to the pristine template.
    const fresh: PipelineDefinition = {
      nodes: template.definition.nodes.map((node) => ({ ...node })),
      edges: template.definition.edges.map((edge) => ({ ...edge }))
    };
    setLoaded(fresh);
    setDraft(fresh);
    setName((current) => current || template.name);
    toast.info(`${template.name} loaded`, "Adjust the blocks, then save it to this project.");
  }

  const blockedProps = {
    authenticated,
    projectId: workspaceLoading ? undefined : projectId,
    error: pipelines.error,
    onRetry: pipelines.refetch,
    entity: "pipelines"
  };
  const blocked = isBlocked(blockedProps);

  if (blocked && !workspaceLoading) {
    return (
      <>
        <PageHeading eyebrow="Automate" title="Workflow" description="Define QA pipelines." />
        <DataState {...blockedProps} />
      </>
    );
  }

  return (
    <>
      <PageHeading
        eyebrow="Automate"
        title="Workflow"
        description="Compose a QA pipeline from trigger, execution, control and reporting blocks, then persist it to this project."
        meta={
          rows.length > 0 ? (
            <span className="text-2xs text-subtle-foreground">
              {formatNumber(versionGroups.length)} {versionGroups.length === 1 ? "workflow" : "workflows"}{" "}
              · {formatNumber(rows.length)} saved {rows.length === 1 ? "version" : "versions"}
            </span>
          ) : null
        }
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        {/* Editor */}
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Pipeline editor</CardTitle>
              <CardDescription>
                Add blocks from the palette, drag to reposition, and connect the right handle of one
                block to the left handle of the next.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <WorkflowCanvas definition={loaded} onChange={setDraft} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader
              action={
                <Switch
                  id="pipeline-enabled"
                  checked={enabled}
                  onCheckedChange={setEnabled}
                  label="Enabled"
                />
              }
            >
              <CardTitle>Save pipeline</CardTitle>
              <CardDescription>
                {draft.nodes.length} {draft.nodes.length === 1 ? "block" : "blocks"} ·{" "}
                {draft.edges.length} {draft.edges.length === 1 ? "connection" : "connections"}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                <Field
                  label="Pipeline name"
                  htmlFor="pipeline-name"
                  required
                  hint="Reusing a name saves a new version of that workflow."
                >
                  <Input
                    id="pipeline-name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Pull request gate"
                    maxLength={255}
                  />
                </Field>
                <Button
                  onClick={onSave}
                  loading={save.isPending}
                  disabled={!canWrite || !name.trim() || draft.nodes.length === 0}
                >
                  <Save />
                  Save pipeline
                </Button>
              </div>

              {draft.nodes.length === 0 ? (
                <p className="text-xs text-subtle-foreground">Add at least one block before saving.</p>
              ) : null}

              {!canWrite ? (
                <p className="text-xs text-muted-foreground">
                  Saving pipelines requires the admin, manager or QA engineer role.
                </p>
              ) : null}

              {save.error ? (
                <ErrorBanner title="Could not save pipeline" description={errorMessage(save.error)} />
              ) : null}
            </CardContent>
          </Card>

          {/*
            There is no run endpoint and no link between a pipeline and an
            execution, so an execution-history panel would have nothing behind it.
          */}
          <div className="flex items-start gap-2.5 rounded-lg border border-info/25 bg-info/[0.07] p-3.5">
            <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden />
            <p className="text-xs leading-5 text-muted-foreground">
              Pipelines are stored definitions. The API has no route to run one and no link between a
              pipeline and an execution, so nothing is triggered on save — a queue-backed worker needs to
              read these definitions and report results through the executions endpoint.
            </p>
          </div>
        </div>

        {/* Library */}
        <div className="space-y-4">
          <Tabs defaultValue="saved">
            <TabsList variant="pill" className="w-full">
              <TabsTrigger variant="pill" value="saved" count={versionGroups.length} className="flex-1">
                <History />
                Saved
              </TabsTrigger>
              <TabsTrigger variant="pill" value="templates" className="flex-1">
                <Sparkles />
                Templates
              </TabsTrigger>
            </TabsList>

            <TabsContent value="saved" className="mt-3">
              {pipelines.isLoading ? (
                <SkeletonList rows={3} />
              ) : versionGroups.length === 0 ? (
                <EmptyState
                  compact
                  kind="empty"
                  icon={Workflow}
                  title="No pipelines saved"
                  description="Build one in the editor, or start from a template."
                />
              ) : (
                <div className="space-y-3">
                  {versionGroups.map((group) => (
                    <Card key={group.name} className="overflow-hidden">
                      <CardHeader
                        action={
                          group.versions.length > 1 ? (
                            <Badge tone="neutral" size="sm">
                              {group.versions.length} versions
                            </Badge>
                          ) : null
                        }
                      >
                        <CardTitle className="truncate">{group.name}</CardTitle>
                      </CardHeader>
                      <ul className="divide-y divide-border">
                        {group.versions.map((pipeline, index) => {
                          const parsed = parseDefinition(pipeline.definition);
                          return (
                            <li key={pipeline.id}>
                              <button
                                type="button"
                                onClick={() => loadPipeline(pipeline)}
                                className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left transition hover:bg-surface-2"
                              >
                                <span
                                  className={cn(
                                    "grid size-6 shrink-0 place-items-center rounded text-2xs font-semibold",
                                    index === 0
                                      ? "bg-primary/10 text-primary"
                                      : "bg-surface-3 text-subtle-foreground"
                                  )}
                                >
                                  v{group.versions.length - index}
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="block text-2xs text-muted-foreground">
                                    {parsed.nodes.length} blocks · {parsed.edges.length} connections
                                  </span>
                                  <span className="block text-2xs text-subtle-foreground">
                                    {formatRelativeTime(pipeline.created_at)}
                                  </span>
                                </span>
                                <Badge tone={pipeline.enabled ? "success" : "neutral"} size="sm">
                                  {pipeline.enabled ? "Enabled" : "Disabled"}
                                </Badge>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </Card>
                  ))}
                </div>
              )}
            </TabsContent>

            <TabsContent value="templates" className="mt-3">
              <div className="space-y-2.5">
                {TEMPLATES.map((template) => (
                  <Card key={template.id} className="p-3.5">
                    <div className="flex items-start gap-2.5">
                      <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
                        <Layers className="size-3.5" aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium">{template.name}</p>
                        <p className="mt-0.5 text-2xs leading-4 text-muted-foreground">
                          {template.description}
                        </p>
                        <p className="mt-1 text-2xs text-subtle-foreground">
                          {template.definition.nodes.length} blocks ·{" "}
                          {template.definition.edges.length} connections
                        </p>
                        <Button
                          variant="secondary"
                          size="xs"
                          className="mt-2"
                          onClick={() => loadTemplate(template)}
                        >
                          Load template
                        </Button>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </>
  );
}
