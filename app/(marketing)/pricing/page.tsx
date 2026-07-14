import Link from "next/link";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const plans = [
  ["Free", "$0", "1 project", "100 AI generations", "Manual exports"],
  ["Starter", "$39/mo", "3 projects", "5k executions", "GitHub integration"],
  ["Pro", "$149/mo", "Unlimited projects", "Parallel testing", "Jira and Slack"],
  ["Enterprise", "Custom", "SSO and SCIM", "VPC deployment", "Custom data retention"]
];

export default function PricingPage() {
  return (
    <main className="mx-auto max-w-7xl px-4 py-16 md:px-8">
      <Link href="/" className="text-sm text-muted-foreground">QAutoAI</Link>
      <h1 className="mt-6 text-4xl font-semibold tracking-tight">Pricing for every QA team.</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">Start with AI-generated suites and scale into enterprise-grade release gates.</p>
      <div className="mt-10 grid gap-4 lg:grid-cols-4">
        {plans.map(([name, price, ...points]) => (
          <Card key={name} className="bg-white/[0.035]">
            <CardHeader>
              <CardTitle>{name}</CardTitle>
              <div className="text-3xl font-semibold">{price}</div>
            </CardHeader>
            <CardContent className="space-y-3">
              {points.map((point) => (
                <div key={point} className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Check className="h-4 w-4 text-primary" />
                  {point}
                </div>
              ))}
              <Button className="mt-5 w-full">{name === "Enterprise" ? "Contact sales" : "Start plan"}</Button>
            </CardContent>
          </Card>
        ))}
      </div>
    </main>
  );
}
