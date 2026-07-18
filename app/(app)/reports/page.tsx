import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { apiFetch, apiStateMessage, getSelectedProject, type BugReport, type ReleaseReport } from "@/lib/api";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const projectResult = await getSelectedProject();
  if (!projectResult.ok) return <EmptyState {...apiStateMessage(projectResult)!} />;
  if (!projectResult.data) return <EmptyState title="No projects found" description="Create a project before generating reports." />;

  const [reportsResult, bugsResult] = await Promise.all([
    apiFetch<ReleaseReport[]>(`/projects/${projectResult.data.id}/release-reports`),
    apiFetch<BugReport[]>(`/projects/${projectResult.data.id}/bug-reports`)
  ]);
  if (!reportsResult.ok) return <EmptyState {...apiStateMessage(reportsResult)!} />;
  if (!bugsResult.ok) return <EmptyState {...apiStateMessage(bugsResult)!} />;

  return (
    <>
      <PageHeading
        eyebrow="AI release report"
        title="Reports"
        description="Release reports and bug reports are loaded from PostgreSQL. No summary is generated unless it has been persisted."
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Release reports</CardTitle>
          </CardHeader>
          <CardContent>
            {reportsResult.data.length === 0 ? (
              <EmptyState title="No release reports" description="Persist release reports through the API before they appear here." />
            ) : (
              <div className="space-y-3">
                {reportsResult.data.map((report) => (
                  <div key={report.id} className="rounded-lg border border-border bg-white/[0.03] p-4">
                    <div className="flex items-center justify-between">
                      <h3 className="font-medium">{report.release}</h3>
                      {report.risk_score !== null && report.risk_score !== undefined && <Badge>{report.risk_score}/100</Badge>}
                    </div>
                    {report.summary && <p className="mt-2 text-sm text-muted-foreground">{report.summary}</p>}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Bug reports</CardTitle>
          </CardHeader>
          <CardContent>
            {bugsResult.data.length === 0 ? (
              <EmptyState title="No bug reports" description="Persist bug reports from real failed executions before they appear here." />
            ) : (
              <div className="space-y-3">
                {bugsResult.data.map((bug) => (
                  <div key={bug.id} className="rounded-lg border border-border bg-white/[0.03] p-4">
                    <h3 className="font-medium">{bug.title}</h3>
                    <p className="mt-2 text-sm text-muted-foreground">
                      {bug.severity} · {bug.priority} · {bug.status}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
