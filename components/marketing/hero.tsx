"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Code2, Globe2, Network, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

/**
 * Capability tiles, not performance claims.
 *
 * These describe what the product actually does — each maps to a shipped
 * screen and a real backend endpoint. Invented figures ("80% less manual QA",
 * "312 tests in 6m 18s") were removed: the same no-fabricated-data rule that
 * governs the app applies to the page selling it.
 */
const CAPABILITIES = [
  { icon: Sparkles, title: "From requirements", detail: "Generate cases from a user story" },
  { icon: Globe2, title: "From a live site", detail: "Crawl pages, forms and flows" },
  { icon: Code2, title: "From your repo", detail: "Detect routes, APIs and tests" }
];

export function MarketingHero() {
  return (
    <section className="relative overflow-hidden border-b border-border">
      <div className="grid-surface absolute inset-0 opacity-40" aria-hidden />
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(50rem 32rem at 15% 0%, hsl(var(--primary) / 0.12), transparent 70%)"
        }}
        aria-hidden
      />

      <div className="relative mx-auto grid max-w-7xl gap-12 px-4 py-16 md:px-8 md:py-24 lg:grid-cols-[0.95fr_1.05fr] lg:items-center">
        <div className="animate-fade-up">
          <Badge tone="primary" size="pill" className="mb-5">
            <Sparkles className="size-3" />
            AI QA automation platform
          </Badge>

          <h1 className="text-4xl font-semibold tracking-tight md:text-6xl">QAutoAI</h1>
          <p className="mt-4 max-w-xl text-base leading-7 text-muted-foreground md:text-lg md:leading-8">
            Turn requirements, live applications and source repositories into a maintained test suite —
            then track every execution, defect and release in one workspace.
          </p>

          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/signup">
              <Button size="lg">
                Start free
                <ArrowRight />
              </Button>
            </Link>
            <Link href="/login">
              <Button size="lg" variant="secondary">
                Sign in
              </Button>
            </Link>
            <Link href="#features">
              <Button size="lg" variant="ghost">
                See what it does
              </Button>
            </Link>
          </div>

          <ul className="mt-10 grid max-w-xl gap-3 sm:grid-cols-3">
            {CAPABILITIES.map((capability) => (
              <li
                key={capability.title}
                className="rounded-lg border border-border bg-surface-2 p-3.5 transition hover:border-border-strong"
              >
                <capability.icon className="size-4 text-primary" aria-hidden />
                <p className="mt-2.5 text-sm font-medium">{capability.title}</p>
                <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{capability.detail}</p>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative">
          {/* Describes a capability rather than asserting a specific run happened. */}
          <div className="absolute -left-4 top-6 z-10 hidden rounded-lg border border-border bg-surface-1/90 p-3 shadow-lg backdrop-blur md:block">
            <div className="flex items-center gap-2 text-sm font-medium text-primary">
              <Network className="size-4" aria-hidden />
              Contract tests from OpenAPI
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Success, validation, negative and auth cases per endpoint
            </p>
          </div>

          <Image
            src="/images/qautoai-hero.png"
            alt="QAutoAI dashboard showing execution trends, coverage and recent activity"
            width={1680}
            height={945}
            priority
            className="rounded-xl border border-border shadow-xl"
          />
        </div>
      </div>
    </section>
  );
}
