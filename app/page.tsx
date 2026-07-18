import Link from "next/link";
import { ArrowRight, Check, FileText, Github, LifeBuoy, PlayCircle } from "lucide-react";
import { MarketingHero } from "@/components/marketing/hero";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { features } from "@/data/platform";

const pricing = [
  { name: "Free", price: "$0", copy: "For freelancers and tiny projects", points: ["100 test generations", "1 project", "Community support"] },
  { name: "Starter", price: "$39", copy: "For startups shipping weekly", points: ["5,000 runs", "3 seats", "CI/CD integrations"] },
  { name: "Pro", price: "$149", copy: "For scaling engineering teams", points: ["Parallel execution", "Visual regression", "Jira and Slack"] },
  { name: "Enterprise", price: "Custom", copy: "For regulated organizations", points: ["SSO and RBAC", "VPC deployment", "Dedicated support"] }
];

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
            <a href="#demo">Demo</a>
            <a href="#pricing">Pricing</a>
            <Link href="/docs">Docs</Link>
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/login">
              <Button size="sm" variant="ghost">Log in</Button>
            </Link>
            <Link href="/signup">
              <Button size="sm">Sign up</Button>
            </Link>
          </div>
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

      <section id="demo" className="border-y border-border bg-white/[0.025]">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-20 md:px-8 lg:grid-cols-[0.8fr_1.2fr] lg:items-center">
          <div>
            <Badge tone="green">Demo video</Badge>
            <h2 className="mt-4 text-3xl font-semibold tracking-tight">Watch the AI build and repair a Playwright suite.</h2>
            <p className="mt-4 text-sm leading-6 text-muted-foreground">
              The session replay, diff viewer, and root cause analysis stay attached to every failed run so developers can reproduce issues quickly.
            </p>
          </div>
          <div className="grid min-h-80 place-items-center rounded-lg border border-border bg-[#07100f]">
            <div className="text-center">
              <PlayCircle className="mx-auto h-14 w-14 text-primary" />
              <p className="mt-4 text-sm text-muted-foreground">Product demo placeholder</p>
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
        <div className="mt-10 grid gap-4 lg:grid-cols-4">
          {pricing.map((plan) => (
            <Card key={plan.name} className="bg-white/[0.035]">
              <CardHeader>
                <CardTitle>{plan.name}</CardTitle>
                <p className="text-sm text-muted-foreground">{plan.copy}</p>
                <div className="pt-4 text-3xl font-semibold">{plan.price}</div>
              </CardHeader>
              <CardContent className="space-y-3">
                {plan.points.map((point) => (
                  <div key={point} className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Check className="h-4 w-4 text-primary" />
                    {point}
                  </div>
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section className="mx-auto grid max-w-7xl gap-4 px-4 pb-20 md:grid-cols-3 md:px-8">
        {[
          ["Testimonials", "Reduced our QA cycle from two days to one release gate."],
          ["FAQ", "Supports Playwright, Cypress, Selenium, OpenAPI, Postman, Jira, Slack, and GitHub."],
          ["Blog", "Read release quality playbooks, AI testing patterns, and CI/CD templates."]
        ].map(([title, copy]) => (
          <Card key={title} className="bg-white/[0.035]">
            <CardContent className="p-6">
              {title === "Testimonials" && <LifeBuoy className="h-5 w-5 text-primary" />}
              {title === "FAQ" && <FileText className="h-5 w-5 text-primary" />}
              {title === "Blog" && <Github className="h-5 w-5 text-primary" />}
              <h3 className="mt-4 font-semibold">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{copy}</p>
            </CardContent>
          </Card>
        ))}
      </section>
    </main>
  );
}
