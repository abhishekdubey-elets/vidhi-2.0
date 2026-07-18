import { PageHeading } from "@/components/page-heading";
import { EmptyState } from "@/components/empty-state";
import { apiStateMessage, getSelectedProject } from "@/lib/api";

export const dynamic = "force-dynamic";

export default async function ScannerPage() {
  const projectResult = await getSelectedProject();
  if (!projectResult.ok) return <EmptyState {...apiStateMessage(projectResult)!} />;
  if (!projectResult.data) return <EmptyState title="No projects found" description="Create a project before running website scans." />;

  return (
    <>
      <PageHeading
        eyebrow="Website scanner"
        title="Website scanner"
        description="No scan results are displayed until the crawler worker persists real scan data for this project."
      />
      <EmptyState
        kind="todo"
        title="TODO: crawler worker is not implemented"
        description="The backend scanner endpoint intentionally returns 501 until authenticated crawling, rate limits, storage, and database persistence are implemented."
      />
    </>
  );
}
