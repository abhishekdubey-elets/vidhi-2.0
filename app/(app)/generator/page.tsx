import { PageHeading } from "@/components/page-heading";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { apiFetch, apiStateMessage, getSelectedProject, type TestCase } from "@/lib/api";

export const dynamic = "force-dynamic";

export default async function GeneratorPage() {
  const projectResult = await getSelectedProject();
  if (!projectResult.ok) return <EmptyState {...apiStateMessage(projectResult)!} />;
  if (!projectResult.data) return <EmptyState title="No projects found" description="Create a project before adding test cases." />;

  const testCasesResult = await apiFetch<TestCase[]>(`/projects/${projectResult.data.id}/test-cases`);
  if (!testCasesResult.ok) return <EmptyState {...apiStateMessage(testCasesResult)!} />;

  return (
    <>
      <PageHeading
        eyebrow="AI test case generator"
        title="Test cases"
        description="All test cases shown here are loaded from PostgreSQL through the backend API."
      />
      <EmptyState
        kind="todo"
        title="TODO: AI generation worker is not connected"
        description="The backend exposes a 501 endpoint until an approved LLM provider, prompt policy, artifact storage, and persistence workflow are implemented."
      />
      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Stored test cases</CardTitle>
        </CardHeader>
        <CardContent>
          {testCasesResult.data.length === 0 ? (
            <EmptyState title="No test cases" description="Create test cases through the CRUD API; generated tests will appear only after they are persisted." />
          ) : (
            <div className="space-y-3">
              {testCasesResult.data.map((testCase) => (
                <div key={testCase.id} className="rounded-lg border border-border bg-white/[0.03] p-4">
                  <h3 className="font-medium">{testCase.title}</h3>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {testCase.framework} · {testCase.category} · {testCase.priority} · {testCase.status}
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
