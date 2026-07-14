import { Eye, ImageOff, Layers3 } from "lucide-react";
import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function VisualRegressionPage() {
  return (
    <>
      <PageHeading
        eyebrow="Visual regression"
        title="Screenshot diffing that explains what changed."
        description="Capture baselines, compare current builds, highlight missing buttons, layout breaks, color changes, alignment issues, and font differences."
        action={<Button><Eye className="h-4 w-4" />Compare build</Button>}
      />
      <div className="grid gap-4 lg:grid-cols-3">
        {["Baseline", "Current", "Difference"].map((title, index) => (
          <Card key={title}>
            <CardHeader>
              <CardTitle>{title}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className={`min-h-96 rounded-lg border border-border p-4 ${index === 2 ? "bg-red-400/10" : "bg-white"}`}>
                <div className="rounded-md bg-slate-100 p-4 text-slate-950">
                  <div className="mb-4 text-lg font-semibold">Your Cart</div>
                  <div className={`mb-3 h-20 rounded-md ${index === 2 ? "bg-red-300/70" : "bg-slate-200"}`} />
                  <div className="grid gap-2">
                    <div className="h-9 rounded-md bg-slate-200" />
                    <div className={index === 1 ? "h-9 rounded-md bg-emerald-500" : "h-9 rounded-md bg-slate-900"} />
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        {[
          ["Missing checkout button", "High", ImageOff],
          ["Cart total shifted 12px", "Medium", Layers3],
          ["Primary color changed", "Low", Eye]
        ].map(([title, severity, Icon]) => (
          <Card key={title as string}>
            <CardContent className="p-5">
              <Icon className="h-5 w-5 text-primary" />
              <h3 className="mt-4 font-semibold">{title as string}</h3>
              <Badge tone={severity === "High" ? "red" : severity === "Medium" ? "amber" : "cyan"} className="mt-3">
                {severity as string}
              </Badge>
            </CardContent>
          </Card>
        ))}
      </div>
    </>
  );
}
