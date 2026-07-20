"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import {
  Check,
  Copy,
  FileCode2,
  History,
  Info,
  Lightbulb,
  Sparkles,
  Wand2
} from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { invalidate, useMutation, useQuery } from "@/hooks/use-query";
import { generateTests, keys, listAiAnalysis, listTestCases } from "@/lib/api/endpoints";
import { errorMessage } from "@/lib/api/client";
import type {
  AIAnalysis,
  AIGenerationOutput,
  AISourceTrace,
  AITestGenerationResult,
  TestCase
} from "@/lib/api/types";
import { DataState, isBlocked } from "@/components/data-state";
import { PageHeading } from "@/components/page-heading";
import { EmptyState, ErrorBanner } from "@/components/empty-state";
import { Badge, StatusChip, severityTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { SkeletonList } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { formatNumber, formatRelativeTime, humanizeToken } from "@/lib/format";

/** Categories the backend accepts; anything else is rejected server-side. */
const CATEGORIES = [
  { value: "functional", label: "Functional", hint: "Core behaviour of the described feature" },
  { value: "regression", label: "Regression", hint: "Guards against previously working behaviour breaking" },
  { value: "smoke", label: "Smoke", hint: "Fast checks that the feature is reachable at all" },
  { value: "negative", label: "Negative", hint: "Invalid input and misuse paths" },
  { value: "boundary", label: "Boundary", hint: "Limits, empty values and off-by-one conditions" },
  { value: "integration", label: "Integration", hint: "Interaction with adjacent systems" },
  { value: "api", label: "API", hint: "Request and response contract checks" },
  { value: "ui", label: "UI", hint: "Rendering and interaction details" },
  { value: "accessibility", label: "Accessibility", hint: "Keyboard, focus and screen reader paths" },
  { value: "security", label: "Security", hint: "Authorisation and injection surfaces" },
  { value: "performance", label: "Performance", hint: "Latency and load-sensitive paths" },
  { value: "edge_case", label: "Edge case", hint: "Unusual but valid scenarios" }
];

const DEFAULT_CATEGORIES = ["functional", "regression", "smoke", "negative", "boundary"];

/**
 * AI test generation.
 *
 * The endpoint persists generated cases as drafts in a single call — it does
 * not return a proposal for review, and the API exposes no update or delete for
 * test cases. This screen therefore states plainly that generation writes
 * immediately, instead of offering approve/edit/discard controls that could not
 * do anything.
 */
export default function GeneratorPage() {
  const { authenticated, projectId, project, isLoading: workspaceLoading } = useWorkspace();
  const toast = useToast();

  const [context, setContext] = React.useState("");
  const [sourceName, setSourceName] = React.useState("");
  const [framework, setFramework] = React.useState("playwright");
  const [selected, setSelected] = React.useState<string[]>(DEFAULT_CATEGORIES);
  const [result, setResult] = React.useState<AITestGenerationResult | null>(null);

  const analyses = useQuery<AIAnalysis[]>(
    projectId ? keys.aiAnalysis(projectId) : null,
    () => listAiAnalysis(projectId!),
    { enabled: Boolean(projectId) }
  );
  const testCases = useQuery<TestCase[]>(
    projectId ? keys.testCases(projectId) : null,
    () => listTestCases(projectId!),
    { enabled: Boolean(projectId) }
  );

  const generationHistory = React.useMemo(
    () => (analyses.data ?? []).filter((entry) => entry.kind === "ai_test_generation"),
    [analyses.data]
  );

  const aiCases = React.useMemo(
    () =>
      (testCases.data ?? []).filter(
        (testCase) => (testCase.source_trace as AISourceTrace)?.kind === "ai_test_generation"
      ),
    [testCases.data]
  );

  const generate = useMutation(() =>
    generateTests(projectId!, {
      context: context.trim(),
      source_name: sourceName.trim() || "Natural language requirement",
      framework,
      categories: selected
    })
  );

  async function onGenerate() {
    if (!projectId || !context.trim() || selected.length === 0) return;
    setResult(null);

    const response = await generate.mutate();
    if (!response) return;

    setResult(response);
    invalidate(keys.testCases(projectId));
    invalidate(keys.aiAnalysis(projectId));
    invalidate(keys.inputSources(projectId));
    invalidate(keys.dashboard(projectId));

    toast.success(
      `${response.created_test_cases.length} test ${response.created_test_cases.length === 1 ? "case" : "cases"} generated`,
      "Saved to this project as drafts."
    );
  }

  const toggleCategory = (value: string) =>
    setSelected((current) =>
      current.includes(value) ? current.filter((item) => item !== value) : [...current, value]
    );

  const blockedProps = {
    authenticated,
    projectId: workspaceLoading ? undefined : projectId,
    error: analyses.error,
    onRetry: analyses.refetch,
    entity: "generation history"
  };
  const blocked = isBlocked(blockedProps);

  if (blocked && !workspaceLoading) {
    return (
      <>
        <PageHeading eyebrow="Author" title="AI Generator" description="Generate test cases from a requirement." />
        <DataState {...blockedProps} />
      </>
    );
  }

  const canGenerate = Boolean(projectId) && context.trim().length > 0 && selected.length > 0;

  return (
    <>
      <PageHeading
        eyebrow="Author"
        title="AI Generator"
        description="Describe a requirement, user story or defect and generate a structured test suite for it."
        meta={
          generationHistory.length > 0 ? (
            <span className="text-2xs text-subtle-foreground">
              {formatNumber(generationHistory.length)} previous{" "}
              {generationHistory.length === 1 ? "generation" : "generations"} ·{" "}
              {formatNumber(aiCases.length)} AI cases in {project?.name ?? "this project"}
            </span>
          ) : null
        }
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        {/* Composer */}
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Context</CardTitle>
              <CardDescription>
                The more specific the requirement, the more precise the generated cases.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Field
                label="Requirement, user story or defect"
                htmlFor="generator-context"
                required
                hint={`${context.length.toLocaleString()} / 50,000 characters`}
              >
                <Textarea
                  id="generator-context"
                  value={context}
                  onChange={(event) => setContext(event.target.value.slice(0, 50_000))}
                  placeholder={
                    "As a returning customer I want to apply a promo code at checkout so that the discount is reflected in the order total before payment.\n\nRules: codes are case-insensitive, expired codes show an inline error, and only one code may be active at a time."
                  }
                  className="min-h-44 leading-6"
                />
              </Field>

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Source name" htmlFor="generator-source" hint="Shown in generation history.">
                  <Input
                    id="generator-source"
                    value={sourceName}
                    onChange={(event) => setSourceName(event.target.value)}
                    placeholder="Checkout promo codes"
                    maxLength={255}
                  />
                </Field>
                <Field label="Target framework" htmlFor="generator-framework">
                  <Select
                    id="generator-framework"
                    value={framework}
                    onChange={(event) => setFramework(event.target.value)}
                  >
                    <option value="playwright">Playwright</option>
                    <option value="cypress">Cypress</option>
                    <option value="selenium">Selenium</option>
                    <option value="jest">Jest</option>
                    <option value="manual">Manual</option>
                  </Select>
                </Field>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader
              action={
                <div className="flex gap-1.5">
                  <Button variant="ghost" size="xs" onClick={() => setSelected(DEFAULT_CATEGORIES)}>
                    Reset
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => setSelected(CATEGORIES.map((category) => category.value))}
                  >
                    Select all
                  </Button>
                </div>
              }
            >
              <CardTitle>Categories</CardTitle>
              <CardDescription>
                {selected.length} selected — one group of cases is generated per category.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap gap-1.5">
                {CATEGORIES.map((category) => {
                  const active = selected.includes(category.value);
                  return (
                    <Tooltip key={category.value} content={category.hint}>
                      <button
                        type="button"
                        onClick={() => toggleCategory(category.value)}
                        aria-pressed={active}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition",
                          active
                            ? "border-primary/30 bg-primary/10 text-primary"
                            : "border-border bg-surface-2 text-muted-foreground hover:border-border-strong hover:text-foreground"
                        )}
                      >
                        {active ? <Check className="size-3" aria-hidden /> : null}
                        {category.label}
                      </button>
                    </Tooltip>
                  );
                })}
              </div>

              {selected.length === 0 ? (
                <p className="mt-3 text-xs text-danger">Select at least one category.</p>
              ) : null}
            </CardContent>
          </Card>

          <div className="flex items-start gap-2.5 rounded-lg border border-info/25 bg-info/[0.07] p-3.5">
            <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden />
            <p className="text-xs leading-5 text-muted-foreground">
              Generated cases are written to this project immediately as{" "}
              <span className="font-medium text-foreground">drafts</span>. The API has no review step and
              no update or delete route for test cases, so there is nothing to approve or discard
              afterwards.
            </p>
          </div>

          <Button
            className="w-full"
            size="lg"
            onClick={onGenerate}
            loading={generate.isPending}
            loadingText="Generating…"
            disabled={!canGenerate}
          >
            <Wand2 />
            Generate test cases
          </Button>

          {generate.error ? (
            <ErrorBanner
              title={
                generate.error.isUnconfigured ? "AI provider not configured" : "Generation failed"
              }
              description={
                generate.error.isUnconfigured
                  ? `${generate.error.message} Set QAUTOAI_OPENAI_API_KEY on the API server to enable generation.`
                  : errorMessage(generate.error)
              }
            />
          ) : null}
        </div>

        {/* Output */}
        <div className="space-y-4">
          {generate.isPending ? (
            <Card>
              <CardContent className="space-y-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="size-4 animate-pulse text-primary" aria-hidden />
                  <p className="text-sm font-medium">Generating test cases…</p>
                </div>
                <p className="text-xs text-muted-foreground">
                  Analysing the requirement across {selected.length}{" "}
                  {selected.length === 1 ? "category" : "categories"} and drafting cases for {framework}.
                </p>
                <Progress value={null} label="Generating test cases" />
                <div className="space-y-2 pt-1">
                  <SkeletonList rows={3} />
                </div>
              </CardContent>
            </Card>
          ) : result ? (
            <GenerationResultPanel result={result} />
          ) : (
            <Tabs defaultValue="history">
              <TabsList>
                <TabsTrigger value="history" count={generationHistory.length}>
                  <History />
                  History
                </TabsTrigger>
                <TabsTrigger value="cases" count={aiCases.length}>
                  <FileCode2 />
                  Generated cases
                </TabsTrigger>
              </TabsList>

              <TabsContent value="history" className="mt-4">
                {analyses.isLoading ? (
                  <SkeletonList rows={3} />
                ) : generationHistory.length === 0 ? (
                  <EmptyState
                    kind="empty"
                    icon={Lightbulb}
                    title="No generations yet"
                    description="Describe a requirement on the left and generate your first suite. Every run is recorded here with its summary, categories and case count."
                  />
                ) : (
                  <Card className="overflow-hidden">
                    <ul className="divide-y divide-border">
                      {generationHistory.map((entry) => {
                        const output = entry.output as AIGenerationOutput;
                        return (
                          <li key={entry.id} className="p-4">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-xs font-medium">
                                  {entry.input_ref ?? "Natural language requirement"}
                                </p>
                                <p className="mt-0.5 text-2xs text-subtle-foreground">
                                  {formatRelativeTime(entry.created_at)}
                                </p>
                              </div>
                              <Badge tone="primary" size="sm">
                                {formatNumber(output.test_case_count ?? 0)} cases
                              </Badge>
                            </div>
                            {output.summary ? (
                              <p className="mt-2 line-clamp-3 text-xs leading-5 text-muted-foreground">
                                {output.summary}
                              </p>
                            ) : null}
                            <div className="mt-2.5 flex flex-wrap gap-1">
                              {output.framework ? (
                                <Badge tone="info" size="sm">
                                  {output.framework}
                                </Badge>
                              ) : null}
                              {(output.categories ?? []).map((category) => (
                                <Badge key={category} tone="neutral" size="sm">
                                  {humanizeToken(category)}
                                </Badge>
                              ))}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </Card>
                )}
              </TabsContent>

              <TabsContent value="cases" className="mt-4">
                {testCases.isLoading ? (
                  <SkeletonList rows={4} />
                ) : aiCases.length === 0 ? (
                  <EmptyState
                    kind="empty"
                    icon={FileCode2}
                    title="No AI-generated cases"
                    description="Cases created by the generator appear here alongside the reasoning recorded for each one."
                  />
                ) : (
                  <div className="space-y-2.5">
                    {aiCases.slice(0, 40).map((testCase) => (
                      <TestCaseCard key={testCase.id} testCase={testCase} />
                    ))}
                    {aiCases.length > 40 ? (
                      <p className="pt-1 text-center text-2xs text-subtle-foreground">
                        Showing the 40 most recent of {formatNumber(aiCases.length)} generated cases.
                      </p>
                    ) : null}
                  </div>
                )}
              </TabsContent>
            </Tabs>
          )}
        </div>
      </div>
    </>
  );
}

function GenerationResultPanel({ result }: { result: AITestGenerationResult }) {
  const output = result.analysis.output as AIGenerationOutput;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          action={
            <Badge tone="success" size="pill">
              <Check className="size-3" />
              Saved as drafts
            </Badge>
          }
        >
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" aria-hidden />
            Generation complete
          </CardTitle>
          <CardDescription>
            {formatNumber(result.created_test_cases.length)} cases written to this project.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {output.summary ? (
            <div className="rounded-lg border border-border bg-surface-2 p-3">
              <p className="mb-1 text-2xs font-semibold uppercase tracking-wider text-subtle-foreground">
                Model summary
              </p>
              <p className="text-xs leading-5 text-muted-foreground">{output.summary}</p>
            </div>
          ) : null}

          <div className="flex flex-wrap gap-1.5">
            {output.framework ? <Badge tone="info" size="sm">{output.framework}</Badge> : null}
            {(output.categories ?? []).map((category) => (
              <Badge key={category} tone="neutral" size="sm">
                {humanizeToken(category)}
              </Badge>
            ))}
          </div>

          <p className="text-2xs text-subtle-foreground">
            Recorded as input source{" "}
            <span className="font-medium text-foreground">{result.input_source.name}</span> ·{" "}
            <Link href={"/api-testing" as Route} className="text-primary hover:underline">
              view all test cases
            </Link>
          </p>
        </CardContent>
      </Card>

      <div className="space-y-2.5">
        {result.created_test_cases.map((testCase) => (
          <TestCaseCard key={testCase.id} testCase={testCase} defaultOpen />
        ))}
      </div>
    </div>
  );
}

function TestCaseCard({ testCase, defaultOpen = false }: { testCase: TestCase; defaultOpen?: boolean }) {
  const [open, setOpen] = React.useState(defaultOpen);
  const [copied, setCopied] = React.useState(false);
  const trace = (testCase.source_trace ?? {}) as AISourceTrace;

  async function copyCode() {
    if (!testCase.code) return;
    try {
      await navigator.clipboard.writeText(testCase.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard access can be denied; the code stays visible either way.
    }
  }

  return (
    <Card className="overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        className="flex w-full items-start gap-3 p-3.5 text-left transition hover:bg-surface-2"
      >
        <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md bg-primary/10 text-primary">
          <FileCode2 className="size-3.5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-medium leading-5">{testCase.title}</span>
          <span className="mt-1.5 flex flex-wrap items-center gap-1">
            <Badge tone="info" size="sm">
              {testCase.framework}
            </Badge>
            <Badge tone="neutral" size="sm">
              {humanizeToken(testCase.category)}
            </Badge>
            <Badge tone={severityTone(testCase.priority)} size="sm">
              {humanizeToken(testCase.priority)}
            </Badge>
            <StatusChip status={testCase.status} size="sm" />
          </span>
        </span>
      </button>

      {open ? (
        <div className="space-y-3 border-t border-border p-3.5">
          {trace.rationale ? (
            <div>
              <p className="mb-1 flex items-center gap-1.5 text-2xs font-semibold uppercase tracking-wider text-subtle-foreground">
                <Lightbulb className="size-3" aria-hidden />
                Why this case
              </p>
              <p className="text-xs leading-5 text-muted-foreground">{trace.rationale}</p>
            </div>
          ) : null}

          {trace.expected_result ? (
            <div>
              <p className="mb-1 text-2xs font-semibold uppercase tracking-wider text-subtle-foreground">
                Expected result
              </p>
              <p className="text-xs leading-5 text-muted-foreground">{trace.expected_result}</p>
            </div>
          ) : null}

          {testCase.code ? (
            <div>
              <div className="mb-1 flex items-center justify-between">
                <p className="text-2xs font-semibold uppercase tracking-wider text-subtle-foreground">
                  Code
                </p>
                <Button variant="ghost" size="xs" onClick={copyCode}>
                  {copied ? <Check /> : <Copy />}
                  {copied ? "Copied" : "Copy"}
                </Button>
              </div>
              <pre className="max-h-80 overflow-auto rounded-lg border border-border bg-surface-2 p-3 font-mono text-2xs leading-5">
                <code>{testCase.code}</code>
              </pre>
            </div>
          ) : (
            <p className="text-xs text-subtle-foreground">
              This case was stored without a code body.
            </p>
          )}
        </div>
      ) : null}
    </Card>
  );
}
