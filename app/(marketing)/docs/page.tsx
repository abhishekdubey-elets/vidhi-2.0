import Link from "next/link";
import { BookOpen, Code2, ServerCog } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

export default function DocsPage() {
  return (
    <main className="mx-auto max-w-5xl px-4 py-16 md:px-8">
      <Link href="/" className="text-sm text-muted-foreground">QAutoAI</Link>
      <h1 className="mt-6 text-4xl font-semibold tracking-tight">Documentation</h1>
      <p className="mt-3 text-muted-foreground">Implementation guides for AI generation, execution workers, integrations, and enterprise deployment.</p>
      <div className="mt-10 grid gap-4 md:grid-cols-3">
        {[
          ["Architecture", "Next.js frontend, FastAPI backend, PostgreSQL, Redis, BullMQ/RabbitMQ, S3, Kubernetes.", ServerCog],
          ["API", "REST endpoints for projects, test cases, executions, bug reports, AI analyses, and integrations.", Code2],
          ["Playbooks", "Connecting GitHub and GitLab, indexing a branch, importing an OpenAPI specification, and publishing release reports.", BookOpen]
        ].map(([title, copy, Icon]) => (
          <Card key={title as string} className="bg-surface-2">
            <CardContent className="p-6">
              <Icon className="h-6 w-6 text-primary" />
              <h2 className="mt-5 font-semibold">{title as string}</h2>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">{copy as string}</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </main>
  );
}
