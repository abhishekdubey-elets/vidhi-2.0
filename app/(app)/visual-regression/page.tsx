import { PageHeading } from "@/components/page-heading";
import { EmptyState } from "@/components/empty-state";
import { apiStateMessage, getSelectedProject } from "@/lib/api";

export const dynamic = "force-dynamic";

export default async function VisualRegressionPage() {
  const projectResult = await getSelectedProject();
  if (!projectResult.ok) return <EmptyState {...apiStateMessage(projectResult)!} />;
  if (!projectResult.data) return <EmptyState title="No projects found" description="Create a project before storing visual regression artifacts." />;

  return (
    <>
      <PageHeading
        eyebrow="Visual regression"
        title="Visual regression"
        description="Screenshot baselines and diffs must come from persisted execution artifacts."
      />
      <EmptyState
        kind="todo"
        title="TODO: visual artifact browser is not implemented"
        description="Add CRUD endpoints for screenshots and baseline comparisons before rendering visual diff reports."
      />
    </>
  );
}
