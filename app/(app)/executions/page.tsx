import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { apiFetch, apiStateMessage, getSelectedProject, type Execution } from "@/lib/api";

export const dynamic = "force-dynamic";

export default async function ExecutionsPage() {
  const projectResult = await getSelectedProject();
  if (!projectResult.ok) return <EmptyState {...apiStateMessage(projectResult)!} />;
  if (!projectResult.data) return <EmptyState title="No projects found" description="Create a project before recording executions." />;

  const executionsResult = await apiFetch<Execution[]>(`/projects/${projectResult.data.id}/executions`);
  if (!executionsResult.ok) return <EmptyState {...apiStateMessage(executionsResult)!} />;

  return (
    <>
      <PageHeading
        eyebrow="AI test executor"
        title="Executions"
        description="Execution records are loaded from PostgreSQL. Browser automation workers must persist real run results before anything appears here."
      />
      <Card>
        <CardHeader>
          <CardTitle>Execution history</CardTitle>
        </CardHeader>
        <CardContent>
          {executionsResult.data.length === 0 ? (
            <EmptyState title="No executions" description="Create executions through the API or connect a worker that records real test run results." />
          ) : (
            <div className="space-y-3">
              {executionsResult.data.map((execution) => (
                <div key={execution.id} className="rounded-lg border border-border bg-white/[0.03] p-4">
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-mono text-xs">{execution.id}</span>
                    <Badge>{execution.status}</Badge>
                  </div>
                  <p className="mt-3 text-sm text-muted-foreground">
                    {execution.passed_tests}/{execution.total_tests} passed · {execution.failed_tests} failed · {execution.duration_seconds}s
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </>
  );
}
