import { Save, Workflow } from "lucide-react";
import { PageHeading } from "@/components/page-heading";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { pipelineBlocks } from "@/data/platform";
import { WorkflowCanvas } from "@/components/workflow/workflow-canvas";

export default function WorkflowPage() {
  return (
    <>
      <PageHeading
        eyebrow="Workflow builder"
        title="Design QA pipelines visually."
        description="Compose browser, API, AI, delay, conditional, database, email, and Slack blocks into reliable release gates."
        action={<Button><Save className="h-4 w-4" />Save pipeline</Button>}
      />
      <div className="grid gap-4 xl:grid-cols-[280px_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Blocks</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {pipelineBlocks.map((block) => (
              <div key={block.title} className="rounded-lg border border-border bg-white/[0.03] p-3">
                <div className="flex items-center gap-3">
                  <block.icon className="h-4 w-4 text-primary" />
                  <div>
                    <div className="text-sm font-medium">{block.title}</div>
                    <div className="text-xs text-muted-foreground">{block.subtitle}</div>
                  </div>
                </div>
                <Badge tone={block.tone as "green" | "cyan" | "amber" | "red"} className="mt-3">Available</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Release gate pipeline</CardTitle>
            <Badge tone="green"><Workflow className="mr-2 h-3.5 w-3.5" />Active</Badge>
          </CardHeader>
          <CardContent>
            <WorkflowCanvas />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
