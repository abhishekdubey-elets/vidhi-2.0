import Link from "next/link";
import { ArrowRight, FileText, Github, LifeBuoy } from "lucide-react";
import { MarketingHero } from "@/components/marketing/hero";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { features } from "@/data/platform";

export default function HomePage() {
  return (
    <main>
      <header className="fixed inset-x-0 top-0 z-40 border-b border-white/10 bg-background/75 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 md:px-8">
          <Link href="/" className="flex items-center gap-2 text-sm font-semibold">
            <span className="grid h-8 w-8 place-items-center rounded-md bg-primary text-primary-foreground">Q</span>
            QAutoAI
          </Link>
          <nav className="hidden items-center gap-6 text-sm text-muted-foreground md:flex">
            <a href="#features">Features</a>
            <a href="#implementation">Status</a>
            <a href="#pricing">Pricing</a>
            <Link href="/docs">Docs</Link>
          </nav>
          <Link href="/dashboard">
            <Button size="sm">Launch app</Button>
          </Link>
        </div>
      </header>

      <div className="pt-16">
        <MarketingHero />
      </div>

      <section id="features" className="mx-auto max-w-7xl px-4 py-20 md:px-8">
        <div className="max-w-3xl">
          <Badge tone="cyan">Complete QA lifecycle</Badge>
          <h2 className="mt-4 text-3xl font-semibold tracking-tight md:text-5xl">One platform from requirement to release report.</h2>
          <p className="mt-4 text-muted-foreground">
            QAutoAI combines LLM reasoning, browser automation, API testing, OCR, computer vision, CI/CD orchestration, and bug triage into a single production workflow.
          </p>
        </div>
        <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {features.map((feature) => (
            <Card key={feature.title} className="bg-white/[0.035]">
              <CardContent className="p-6">
                <feature.icon className="h-6 w-6 text-primary" />
                <h3 className="mt-5 text-lg font-semibold">{feature.title}</h3>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">{feature.description}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section id="implementation" className="border-y border-border bg-white/[0.025]">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-20 md:px-8 lg:grid-cols-[0.8fr_1.2fr] lg:items-center">
          <div>
            <Badge tone="green">Implementation status</Badge>
            <h2 className="mt-4 text-3xl font-semibold tracking-tight">Production data path first.</h2>
            <p className="mt-4 text-sm leading-6 text-muted-foreground">
              The app now requires real API, authentication, authorization, and PostgreSQL records. Unimplemented automation workers are marked as TODO until real implementations are connected.
            </p>
          </div>
          <div className="rounded-lg border border-border bg-[#07100f] p-6">
            <div className="grid gap-3">
              {["Database-backed metrics", "Authenticated CRUD APIs", "Empty states for missing data", "TODO markers for unfinished workers"].map((item) => (
                <div key={item} className="rounded-lg border border-border bg-white/[0.03] p-4 text-sm text-muted-foreground">
                  {item}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section id="pricing" className="mx-auto max-w-7xl px-4 py-20 md:px-8">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <Badge tone="amber">Pricing</Badge>
            <h2 className="mt-4 text-3xl font-semibold tracking-tight">Scale from solo QA to enterprise release gates.</h2>
          </div>
          <Link href="/pricing">
            <Button variant="secondary">
              Compare plans
              <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
        </div>
        <Card className="mt-10 bg-white/[0.035]">
          <CardContent className="p-6">
            <h3 className="font-semibold">TODO: connect billing catalog</h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Pricing plans should be read from Stripe or the subscriptions table before they are displayed. No hardcoded plan limits are shown.
            </p>
          </CardContent>
        </Card>
      </section>

      <section className="mx-auto grid max-w-7xl gap-4 px-4 pb-20 md:grid-cols-3 md:px-8">
        {[
          ["Operations", "Provision organizations, users, projects, and memberships before product pages show data."],
          ["API", "Use authenticated backend CRUD endpoints for projects, test cases, executions, bugs, reports, and integrations."],
          ["Workers", "TODO: connect browser automation, scanner, visual diff, AI, and reporting workers."]
        ].map(([title, copy]) => (
          <Card key={title} className="bg-white/[0.035]">
            <CardContent className="p-6">
              {title === "Operations" && <LifeBuoy className="h-5 w-5 text-primary" />}
              {title === "API" && <FileText className="h-5 w-5 text-primary" />}
              {title === "Workers" && <Github className="h-5 w-5 text-primary" />}
              <h3 className="mt-4 font-semibold">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{copy}</p>
            </CardContent>
          </Card>
        ))}
      </section>
    </main>
  );
}
