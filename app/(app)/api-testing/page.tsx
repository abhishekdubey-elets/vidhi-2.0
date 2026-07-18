import { PageHeading } from "@/components/page-heading";
import { EmptyState } from "@/components/empty-state";
import { apiFetch, apiStateMessage, getSelectedProject, type TestCase } from "@/lib/api";

export const dynamic = "force-dynamic";

export default async function ApiTestingPage() {
  const projectResult = await getSelectedProject();
  if (!projectResult.ok) return <EmptyState {...apiStateMessage(projectResult)!} />;
  if (!projectResult.data) return <EmptyState title="No projects found" description="Create a project before importing API specs." />;

  const testCasesResult = await apiFetch<TestCase[]>(`/projects/${projectResult.data.id}/test-cases`);
  if (!testCasesResult.ok) return <EmptyState {...apiStateMessage(testCasesResult)!} />;

  const apiTests = testCasesResult.data.filter((testCase) => testCase.category.toLowerCase().includes("api"));

  return (
    <>
      <PageHeading
        eyebrow="API testing"
        title="API test cases"
        description="API testing data is loaded from persisted test cases. No request matrix is generated until a spec import worker exists."
      />
      <EmptyState
        kind="todo"
        title="TODO: OpenAPI/Postman importer is not implemented"
        description="Implement spec ingestion and persist generated CRUD/auth/validation/load test cases before displaying API coverage."
      />
      <div className="mt-4">
        {apiTests.length === 0 ? (
          <EmptyState title="No API test cases" description="Persist API test cases through the backend before they can be displayed here." />
        ) : (
          apiTests.map((testCase) => (
            <div key={testCase.id} className="mb-3 rounded-lg border border-border bg-white/[0.03] p-4">
              <h3 className="font-medium">{testCase.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{testCase.framework} · {testCase.status}</p>
            </div>
          ))
        )}
      </div>
    </>
  );
}
