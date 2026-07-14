import { FormInput, Globe2, MousePointerClick, Route, ScanLine } from "lucide-react";
import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";

export default function ScannerPage() {
  return (
    <>
      <PageHeading
        eyebrow="Website scanner"
        title="Crawl, understand, and map application behavior."
        description="The scanner detects pages, forms, buttons, dropdowns, auth flows, downloads, uploads, and critical workflows, then converts them into a coverage graph."
        action={<Button><ScanLine className="h-4 w-4" />Start scan</Button>}
      />
      <Card>
        <CardContent className="grid gap-3 p-4 md:grid-cols-[1fr_auto]">
          <Input defaultValue="https://app.acme.test" aria-label="Website URL" />
          <Button>Scan website</Button>
        </CardContent>
      </Card>
      <div className="mt-4 grid gap-4 lg:grid-cols-4">
        {[
          ["Pages crawled", "47", Globe2, "green"],
          ["Forms detected", "18", FormInput, "cyan"],
          ["Actions mapped", "236", MousePointerClick, "green"],
          ["Workflows built", "12", Route, "amber"]
        ].map(([label, value, Icon, tone]) => (
          <Card key={label as string}>
            <CardContent className="p-5">
              <Icon className="h-5 w-5 text-primary" />
              <div className="mt-4 text-3xl font-semibold">{value as string}</div>
              <div className="mt-1 flex items-center justify-between text-sm text-muted-foreground">
                {label as string}
                <Badge tone={tone as "green" | "cyan" | "amber"}>AI</Badge>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
        <Card>
          <CardHeader>
            <CardTitle>Application map</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid-surface min-h-96 rounded-lg border border-border p-6">
              {["Login", "Dashboard", "Catalog", "Cart", "Checkout", "Billing", "Settings", "Invite team"].map((node, index) => (
                <div
                  key={node}
                  className="mb-3 inline-flex min-w-36 items-center justify-between rounded-lg border border-border bg-[#07100f] px-4 py-3 text-sm"
                  style={{ marginLeft: `${(index % 3) * 54}px` }}
                >
                  {node}
                  <span className="ml-3 h-2 w-2 rounded-full bg-primary" />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Coverage map</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            {[
              ["Auth flows", 92],
              ["Checkout paths", 78],
              ["Settings forms", 74],
              ["Error states", 52],
              ["Accessibility", 66]
            ].map(([label, value]) => (
              <div key={label as string}>
                <div className="mb-2 flex justify-between text-sm">
                  <span>{label as string}</span>
                  <span className="text-muted-foreground">{value as number}%</span>
                </div>
                <Progress value={value as number} />
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
