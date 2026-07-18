"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight, Database, PlayCircle, ShieldCheck, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export function MarketingHero() {
  return (
    <section className="relative overflow-hidden border-b border-border">
      <div className="grid-surface absolute inset-0 opacity-35" />
      <div className="relative mx-auto grid min-h-[92vh] max-w-7xl gap-10 px-4 py-6 md:px-8 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
        <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7 }}>
          <Badge tone="green" className="mb-5">
            <Sparkles className="mr-2 h-3.5 w-3.5" />
            AI QA engineer for every release
          </Badge>
          <h1 className="max-w-4xl text-5xl font-semibold tracking-tight md:text-7xl">
            QAutoAI
          </h1>
          <p className="mt-5 max-w-2xl text-lg leading-8 text-muted-foreground">
            Generate, execute, analyze, repair, and report software tests with autonomous AI agents built for product, QA, and engineering teams.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="/dashboard">
              <Button size="lg">
                Open dashboard
                <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
            <Link href="#implementation">
              <Button size="lg" variant="secondary">
                <PlayCircle className="h-4 w-4" />
                Implementation status
              </Button>
            </Link>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.8, delay: 0.1 }}
          className="relative"
        >
          <div className="rounded-lg border border-white/10 bg-[#07100f] p-6 shadow-soft">
            <div className="grid gap-4 md:grid-cols-2">
              {[
                ["PostgreSQL", "Persistent source of truth", Database],
                ["Authenticated API", "JWT and organization RBAC", ShieldCheck],
                ["Workers", "TODO: connect execution agents", Sparkles],
                ["Reports", "TODO: persist generated summaries", PlayCircle]
              ].map(([title, copy, Icon]) => (
                <div key={title as string} className="rounded-lg border border-border bg-white/[0.03] p-5">
                  <Icon className="h-5 w-5 text-primary" />
                  <h3 className="mt-4 font-semibold">{title as string}</h3>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">{copy as string}</p>
                </div>
              ))}
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
