import { Copy, FileCode2, Sparkles, Wand2 } from "lucide-react";
import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";

const testTypes = ["Functional", "Regression", "Smoke", "Integration", "Boundary", "Negative", "Edge cases", "Security"];

export default function GeneratorPage() {
  return (
    <>
      <PageHeading
        eyebrow="AI test case generator"
        title="Create executable suites from product context."
        description="Upload PRDs, user stories, Figma links, URLs, API docs, videos, or screenshots. QAutoAI produces Playwright, Cypress, Selenium, and manual test cases with expected results."
        action={<Button><Wand2 className="h-4 w-4" />Generate tests</Button>}
      />

      <div className="grid gap-4 xl:grid-cols-[0.95fr_1.05fr]">
        <Card>
          <CardHeader>
            <CardTitle>Source context</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <Input placeholder="Website URL" defaultValue="https://app.acme.test/checkout" />
              <Input placeholder="Repository branch" defaultValue="release/2.8" />
            </div>
            <Textarea defaultValue={`User story: As a returning customer, I want to apply a coupon and complete checkout with saved payment details so that I can purchase quickly.\n\nAcceptance criteria:\n- Coupon validation supports expired and single-use coupons\n- Saved payment requires CVV confirmation\n- Order confirmation includes email receipt`} />
            <div className="grid gap-3 md:grid-cols-2">
              {testTypes.map((type) => (
                <label key={type} className="flex items-center gap-3 rounded-lg border border-border bg-white/[0.03] p-3 text-sm">
                  <input type="checkbox" defaultChecked className="accent-teal-400" />
                  {type}
                </label>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Generated Playwright suite</CardTitle>
            <Button variant="secondary" size="sm">
              <Copy className="h-4 w-4" />
              Copy
            </Button>
          </CardHeader>
          <CardContent>
            <pre className="overflow-x-auto rounded-lg border border-border bg-[#050908] p-4 text-xs leading-6 text-teal-50">
{`import { test, expect } from "@playwright/test";

test.describe("Checkout coupon flow", () => {
  test("applies valid coupon and completes order", async ({ page }) => {
    await page.goto("/checkout");
    await page.getByLabel("Promo code").fill("QA20");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText("Discount -$51.60")).toBeVisible();
    await page.getByLabel("CVV").fill("123");
    await page.getByRole("button", { name: "Place order" }).click();
    await expect(page.getByRole("heading", { name: /order confirmed/i })).toBeVisible();
  });
});`}
            </pre>
            <div className="mt-4 grid gap-3 md:grid-cols-3">
              {["12 functional", "8 negative", "5 edge cases"].map((item) => (
                <div key={item} className="rounded-lg border border-border bg-white/[0.03] p-3 text-sm text-muted-foreground">
                  <FileCode2 className="mb-2 h-4 w-4 text-primary" />
                  {item}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>AI generation strategy</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-4">
          {["Requirement understanding", "Test prioritization", "Risk prediction", "Traceability matrix"].map((item) => (
            <div key={item} className="rounded-lg border border-border bg-white/[0.03] p-4">
              <Sparkles className="h-5 w-5 text-primary" />
              <p className="mt-3 text-sm">{item}</p>
              <Badge tone="green" className="mt-3">Enabled</Badge>
            </div>
          ))}
        </CardContent>
      </Card>
    </>
  );
}
