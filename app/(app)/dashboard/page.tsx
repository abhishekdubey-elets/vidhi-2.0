import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { apiFetch, apiStateMessage, getSelectedProject, type DashboardMetrics, type Execution } from "@/lib/api";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const projectResult = await getSelectedProject();
  if (!projectResult.ok) return <EmptyState {...apiStateMessage(projectResult)!} />;
  if (!projectResult.data) {
    return (
      <EmptyState
        title="No projects found"
        description="Create a project through the backend API before dashboard metrics can be calculated."
      />
    );
  }

  const [metricsResult, executionsResult] = await Promise.all([
    apiFetch<DashboardMetrics>(`/projects/${projectResult.data.id}/dashboard`),
    apiFetch<Execution[]>(`/projects/${projectResult.data.id}/executions`)
  ]);

  if (!metricsResult.ok) return <EmptyState {...apiStateMessage(metricsResult)!} />;
  if (!executionsResult.ok) return <EmptyState {...apiStateMessage(executionsResult)!} />;

  const metrics = metricsResult.data;
  const executions = executionsResult.data;

  return (
    <>
      <PageHeading
        eyebrow="Live command center"
        title={projectResult.data.name}
        description="Metrics are calculated from PostgreSQL test cases, executions, and bug reports for the selected project."
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        {[
          ["Test cases", metrics.total_test_cases],
          ["Executions", metrics.total_executions],
          ["Passed tests", metrics.passed_tests],
          ["Failed tests", metrics.failed_tests],
          ["Open bugs", metrics.open_bug_reports]
        ].map(([label, value]) => (
          <Card key={label as string}>
            <CardContent className="p-5">
              <div className="text-sm text-muted-foreground">{label as string}</div>
              <div className="mt-4 text-3xl font-semibold">{value as number}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="mt-4">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Quality summary</CardTitle>
          <Badge tone={metrics.pass_rate === null ? "neutral" : "green"}>
            {metrics.pass_rate === null ? "No executions" : `${metrics.pass_rate}% pass rate`}
          </Badge>
        </CardHeader>
        <CardContent>
          {metrics.total_executions === 0 ? (
            <EmptyState
              title="No execution data"
              description="Run tests through the execution API to populate pass rate, duration, and failure metrics."
            />
          ) : (
            <div className="grid gap-4 md:grid-cols-3">
              <div className="rounded-lg border border-border bg-white/[0.03] p-4">
                <div className="text-sm text-muted-foreground">Executed tests</div>
                <div className="mt-3 text-2xl font-semibold">{metrics.total_executed_tests}</div>
              </div>
              <div className="rounded-lg border border-border bg-white/[0.03] p-4">
                <div className="text-sm text-muted-foreground">Total duration</div>
                <div className="mt-3 text-2xl font-semibold">{metrics.total_duration_seconds}s</div>
              </div>
              <div className="rounded-lg border border-border bg-white/[0.03] p-4">
                <div className="text-sm text-muted-foreground">Bug reports</div>
                <div className="mt-3 text-2xl font-semibold">{metrics.total_bug_reports}</div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Recent executions</CardTitle>
        </CardHeader>
        <CardContent>
          {executions.length === 0 ? (
            <EmptyState title="No executions" description="Execution rows will appear here after they are created by workers or API clients." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="text-muted-foreground">
                  <tr className="border-b border-border">
                    <th className="py-3 font-medium">ID</th>
                    <th className="py-3 font-medium">Status</th>
                    <th className="py-3 font-medium">Passed</th>
                    <th className="py-3 font-medium">Failed</th>
                    <th className="py-3 font-medium">Duration</th>
                    <th className="py-3 font-medium">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {executions.map((run) => (
                    <tr key={run.id} className="border-b border-border/70">
                      <td className="py-3 font-mono text-xs">{run.id}</td>
                      <td className="py-3"><Badge>{run.status}</Badge></td>
                      <td className="py-3 text-muted-foreground">{run.passed_tests}</td>
                      <td className="py-3 text-muted-foreground">{run.failed_tests}</td>
                      <td className="py-3 text-muted-foreground">{run.duration_seconds}s</td>
                      <td className="py-3 text-muted-foreground">{new Date(run.created_at).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </>
  );
}
