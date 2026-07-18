import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { WorkflowCanvas } from "@/components/workflow/workflow-canvas";
import { apiFetch, apiStateMessage, getSelectedProject, type WorkflowPipeline } from "@/lib/api";

export const dynamic = "force-dynamic";

export default async function WorkflowPage() {
  const projectResult = await getSelectedProject();
  if (!projectResult.ok) return <EmptyState {...apiStateMessage(projectResult)!} />;
  if (!projectResult.data) return <EmptyState title="No projects found" description="Create a project before building QA workflows." />;

  const pipelinesResult = await apiFetch<WorkflowPipeline[]>(`/projects/${projectResult.data.id}/workflow-pipelines`);
  if (!pipelinesResult.ok) return <EmptyState {...apiStateMessage(pipelinesResult)!} />;

  return (
    <>
      <PageHeading
        eyebrow="Workflow builder"
        title="Workflow pipelines"
        description="Pipelines are loaded from PostgreSQL. The canvas renders only persisted workflow definitions."
      />
      {pipelinesResult.data.length === 0 ? (
        <EmptyState title="No workflow pipelines" description="Create a workflow pipeline through the backend API before the builder can render it." />
      ) : (
        <div className="grid gap-4">
          {pipelinesResult.data.map((pipeline) => (
            <Card key={pipeline.id}>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle>{pipeline.name}</CardTitle>
                <Badge tone={pipeline.enabled ? "green" : "neutral"}>{pipeline.enabled ? "Enabled" : "Disabled"}</Badge>
              </CardHeader>
              <CardContent>
                <WorkflowCanvas definition={pipeline.definition as { nodes?: never[]; edges?: never[] }} />
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
