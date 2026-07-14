import { Download, Play, RotateCcw, Video } from "lucide-react";
import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";

const steps = [
  ["Open login page", "passed", "1.2s"],
  ["Enter credentials", "passed", "2.4s"],
  ["Multi-factor auth", "passed", "4.1s"],
  ["Load dashboard", "passed", "1.1s"],
  ["Add item to cart", "passed", "1.3s"],
  ["Update quantity", "failed", "0.8s"],
  ["Apply coupon", "queued", "-"]
];

export default function ExecutionsPage() {
  return (
    <>
      <PageHeading
        eyebrow="AI test executor"
        title="Parallel browser and API execution with replay."
        description="Launch Chrome, Firefox, Safari, and Edge, fill forms, upload and download files, authenticate sessions, and run responsive suites at scale."
        action={<Button><Play className="h-4 w-4" />Run suite</Button>}
      />
      <div className="grid gap-4 xl:grid-cols-[0.9fr_1.1fr]">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Run #2417</CardTitle>
            <Badge tone="red">1 failure</Badge>
          </CardHeader>
          <CardContent>
            <div className="mb-5 grid grid-cols-3 gap-3 text-center">
              {[
                ["312", "Total"],
                ["298", "Passed"],
                ["8", "Failed"]
              ].map(([value, label]) => (
                <div key={label} className="rounded-lg border border-border bg-white/[0.03] p-3">
                  <div className="text-2xl font-semibold">{value}</div>
                  <div className="text-xs text-muted-foreground">{label}</div>
                </div>
              ))}
            </div>
            <div className="space-y-3">
              {steps.map(([label, status, duration]) => (
                <div key={label} className="flex items-center justify-between rounded-lg border border-border bg-white/[0.03] p-3 text-sm">
                  <span>{label}</span>
                  <span className="flex items-center gap-3 text-muted-foreground">
                    <Badge tone={status === "failed" ? "red" : status === "queued" ? "amber" : "green"}>{status}</Badge>
                    {duration}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Session replay</CardTitle>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm"><Video className="h-4 w-4" />Video</Button>
              <Button variant="secondary" size="sm"><Download className="h-4 w-4" />Artifacts</Button>
            </div>
          </CardHeader>
          <CardContent>
            <div className="grid min-h-96 place-items-center rounded-lg border border-border bg-[#050908]">
              <div className="w-[82%] rounded-lg border border-border bg-white text-slate-950">
                <div className="border-b border-slate-200 px-4 py-3 text-sm font-medium">Your Cart</div>
                <div className="p-5">
                  <div className="flex items-center justify-between rounded-md bg-slate-100 p-4">
                    <span>AeroStride X1</span>
                    <span>$258.00</span>
                  </div>
                  <div className="mt-4 flex gap-2">
                    <div className="h-10 flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-500">QA20</div>
                    <div className="h-10 rounded-md bg-slate-900 px-4 py-2 text-sm text-white">Apply</div>
                  </div>
                </div>
              </div>
            </div>
            <div className="mt-4 flex items-center gap-3">
              <Progress value={68} className="flex-1" indicatorClassName="bg-red-400" />
              <Button variant="ghost" size="icon" aria-label="Replay"><RotateCcw className="h-4 w-4" /></Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
