import { Bug, FileSearch, GitCompareArrows, Gauge, ShieldAlert } from "lucide-react";
import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function ReportsPage() {
  return (
    <>
      <PageHeading
        eyebrow="AI release report"
        title="Explain release readiness in plain language."
        description="Summarize bugs fixed, new bugs, coverage changes, performance shifts, accessibility issues, security findings, and overall release risk."
        action={<Button><FileSearch className="h-4 w-4" />Generate report</Button>}
      />
      <div className="grid gap-4 lg:grid-cols-5">
        {[
          ["Bugs fixed", "38", Bug, "green"],
          ["New bugs", "6", ShieldAlert, "amber"],
          ["Coverage change", "+9.4%", GitCompareArrows, "green"],
          ["Performance", "-180ms LCP", Gauge, "cyan"],
          ["Risk score", "12/100", FileSearch, "green"]
        ].map(([label, value, Icon, tone]) => (
          <Card key={label as string}>
            <CardContent className="p-5">
              <Icon className="h-5 w-5 text-primary" />
              <div className="mt-4 text-2xl font-semibold">{value as string}</div>
              <div className="mt-1 flex items-center justify-between text-sm text-muted-foreground">
                {label as string}
                <Badge tone={tone as "green" | "cyan" | "amber"}>AI</Badge>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Executive summary</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm leading-7 text-muted-foreground">
          <p>
            Release 2.8 is low risk. Checkout coverage improved after adding coupon, saved payment, and order confirmation flows. One high-severity visual regression remains in the cart total component and should block production until verified.
          </p>
          <div className="grid gap-3 md:grid-cols-3">
            {["Attach to Jira", "Send to Slack", "Export PDF"].map((action) => (
              <Button key={action} variant="secondary">{action}</Button>
            ))}
          </div>
        </CardContent>
      </Card>
      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Root cause analysis</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 lg:grid-cols-3">
          {[
            ["Possible reason", "Cart discount calculation changed in the promotion service without matching UI fixture updates."],
            ["Affected files", "apps/web/cart/summary.tsx, services/promotions/apply_coupon.py"],
            ["Suggested fix", "Add rounded discount total helper and update Playwright assertion to accessible total label."]
          ].map(([title, copy]) => (
            <div key={title} className="rounded-lg border border-border bg-white/[0.03] p-4">
              <h3 className="font-medium">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{copy}</p>
            </div>
          ))}
        </CardContent>
      </Card>
    </>
  );
}
