"use client";

import * as React from "react";
import Link from "next/link";
import { Bot, Globe2, GitBranch, ShieldCheck } from "lucide-react";

const HIGHLIGHTS = [
  {
    icon: Bot,
    title: "Generate from requirements",
    detail: "Turn a user story into functional, negative and boundary cases in one pass."
  },
  {
    icon: Globe2,
    title: "Map a live application",
    detail: "Crawl same-origin pages and build a coverage baseline from real page structure."
  },
  {
    icon: GitBranch,
    title: "Read the repository",
    detail: "Detect routes, API endpoints and existing tests directly from a connected branch."
  }
];

/**
 * Split layout shared by login and signup: form on the left, product framing on
 * the right. The right pane is decorative and hidden below `lg`.
 */
export function AuthShell({
  title,
  subtitle,
  footer,
  children
}: {
  title: string;
  subtitle: string;
  footer: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      {/* Form */}
      <div className="flex flex-col px-5 py-8 sm:px-10">
        <Link href="/" className="inline-flex items-center gap-2.5 self-start">
          <span className="grid size-8 place-items-center rounded-md bg-primary text-primary-foreground shadow-sm">
            <ShieldCheck className="size-4" />
          </span>
          <span className="text-sm font-semibold tracking-tight">QAutoAI</span>
        </Link>

        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-sm animate-fade-up">
            <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
            <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{subtitle}</p>
            <div className="mt-6">{children}</div>
          </div>
        </div>

        <div className="text-center text-sm text-muted-foreground">{footer}</div>
      </div>

      {/* Product framing */}
      <div className="relative hidden overflow-hidden border-l border-border bg-surface-2 lg:block">
        <div className="grid-surface absolute inset-0 opacity-60" aria-hidden />
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(60rem 40rem at 80% 0%, hsl(var(--primary) / 0.12), transparent 70%)"
          }}
          aria-hidden
        />

        <div className="relative flex h-full flex-col justify-center px-12 py-16">
          <p className="text-2xs font-semibold uppercase tracking-wider text-primary">
            AI QA automation
          </p>
          <h2 className="mt-3 max-w-md text-2xl font-semibold leading-tight tracking-tight">
            Design, run and report on your test suite from one workspace.
          </h2>

          <ul className="mt-10 space-y-6">
            {HIGHLIGHTS.map((item) => (
              <li key={item.title} className="flex gap-3.5">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-surface-1 text-primary shadow-sm">
                  <item.icon className="size-4" aria-hidden />
                </span>
                <div>
                  <p className="text-sm font-medium">{item.title}</p>
                  <p className="mt-0.5 max-w-sm text-xs leading-5 text-muted-foreground">
                    {item.detail}
                  </p>
                </div>
              </li>
            ))}
          </ul>

          <p className="mt-12 max-w-md text-2xs leading-5 text-subtle-foreground">
            Every metric in QAutoAI comes from your own executions, scans and repositories. Empty
            projects show empty states — never sample data.
          </p>
        </div>
      </div>
    </main>
  );
}
