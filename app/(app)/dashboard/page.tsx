import { AlertTriangle, ArrowUpRight, Bot, CheckCircle2, Clock, GitBranch } from "lucide-react";
import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { BrowserDistribution, CoverageBars, ExecutionTrend } from "@/components/dashboard/charts";
import { StatCard } from "@/components/dashboard/stat-card";
import { aiSuggestions, dashboardStats, recentRuns } from "@/data/platform";

export default function DashboardPage() {
  return (
    <>
      <PageHeading
        eyebrow="Live command center"
        title="AI-managed quality across every release."
        description="Monitor coverage, failures, browser distribution, flaky tests, bug trends, and AI suggestions from a single project dashboard."
        action={<Button>Run full suite</Button>}
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-6">
        {dashboardStats.map((stat) => (
          <StatCard key={stat.label} {...stat} />
        ))}
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.4fr_0.9fr]">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Execution trend</CardTitle>
            <Badge tone="green">7 day quality</Badge>
          </CardHeader>
          <CardContent>
            <ExecutionTrend />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>AI suggestions</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {aiSuggestions.map((suggestion) => (
              <div key={suggestion} className="flex gap-3 rounded-lg border border-border bg-white/[0.03] p-3">
                <Bot className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <p className="text-sm leading-6 text-muted-foreground">{suggestion}</p>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Coverage map</CardTitle>
          </CardHeader>
          <CardContent>
            <CoverageBars />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Browser distribution</CardTitle>
          </CardHeader>
          <CardContent>
            <BrowserDistribution />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Release risk</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="rounded-lg border border-border bg-white/[0.03] p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Risk score</span>
                <Badge tone="green">Low</Badge>
              </div>
              <div className="mt-5 text-5xl font-semibold">12</div>
              <Progress value={12} className="mt-5" />
            </div>
            <div className="mt-4 space-y-3">
              {[
                ["Checkout selectors repaired", CheckCircle2, "green"],
                ["Billing API latency elevated", AlertTriangle, "amber"],
                ["PR #842 includes 26 new tests", GitBranch, "cyan"],
                ["Median execution time improved", Clock, "green"]
              ].map(([label, Icon, tone]) => (
                <div key={label as string} className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 text-muted-foreground">
                    <Icon className="h-4 w-4" />
                    {label as string}
                  </span>
                  <Badge tone={tone as "green" | "cyan" | "amber"}>OK</Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Recent executions</CardTitle>
          <Button variant="ghost" size="sm">
            View all
            <ArrowUpRight className="h-4 w-4" />
          </Button>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="text-muted-foreground">
                <tr className="border-b border-border">
                  <th className="py-3 font-medium">Run</th>
                  <th className="py-3 font-medium">Suite</th>
                  <th className="py-3 font-medium">Branch</th>
                  <th className="py-3 font-medium">Status</th>
                  <th className="py-3 font-medium">Duration</th>
                  <th className="py-3 font-medium">Browser</th>
                </tr>
              </thead>
              <tbody>
                {recentRuns.map((run) => (
                  <tr key={run.id} className="border-b border-border/70">
                    <td className="py-3 font-medium">{run.id}</td>
                    <td className="py-3 text-muted-foreground">{run.suite}</td>
                    <td className="py-3 text-muted-foreground">{run.branch}</td>
                    <td className="py-3">
                      <Badge tone={run.status === "Failed" ? "red" : run.status === "Review" ? "amber" : "green"}>
                        {run.status}
                      </Badge>
                    </td>
                    <td className="py-3 text-muted-foreground">{run.duration}</td>
                    <td className="py-3 text-muted-foreground">{run.browser}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </>
  );
}
