"use client";

import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight, PlayCircle, ShieldCheck, Sparkles } from "lucide-react";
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
            <Link href="#demo">
              <Button size="lg" variant="secondary">
                <PlayCircle className="h-4 w-4" />
                Watch demo
              </Button>
            </Link>
          </div>
          <div className="mt-8 grid max-w-2xl grid-cols-3 gap-3">
            {[
              ["80%+", "manual QA reduction"],
              ["24/7", "agentic exploration"],
              ["12 min", "release risk report"]
            ].map(([value, label]) => (
              <div key={label} className="rounded-lg border border-border bg-white/[0.04] p-4">
                <div className="text-xl font-semibold">{value}</div>
                <div className="mt-1 text-xs leading-5 text-muted-foreground">{label}</div>
              </div>
            ))}
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.8, delay: 0.1 }}
          className="relative"
        >
          <div className="absolute -left-4 top-6 z-10 hidden rounded-lg border border-primary/30 bg-[#07100f]/88 p-3 text-sm shadow-soft backdrop-blur md:block">
            <div className="flex items-center gap-2 text-primary">
              <ShieldCheck className="h-4 w-4" />
              Regression suite passed
            </div>
            <p className="mt-1 text-xs text-muted-foreground">312 tests in 6m 18s</p>
          </div>
          <Image
            src="/images/qautoai-hero.png"
            alt="QAutoAI product dashboard with test execution, bug reports, and visual regression"
            width={1680}
            height={945}
            priority
            className="rounded-lg border border-white/10 shadow-soft"
          />
        </motion.div>
      </div>
    </section>
  );
}
