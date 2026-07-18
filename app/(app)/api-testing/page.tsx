import { FileJson2, KeyRound, Shield, UploadCloud, Zap } from "lucide-react";
import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export default function ApiTestingPage() {
  return (
    <>
      <PageHeading
        eyebrow="API testing"
        title="Generate contract, CRUD, auth, validation, and load tests."
        description="Import Swagger, OpenAPI, or Postman collections and let AI infer edge cases, invalid payloads, authentication rules, rate limits, and dependency ordering."
        action={<Button><UploadCloud className="h-4 w-4" />Import spec</Button>}
      />
      <Card>
        <CardContent className="grid gap-3 p-4 md:grid-cols-[1fr_auto]">
          <Input defaultValue="https://api.acme.test/openapi.json" />
          <Button>Analyze API</Button>
        </CardContent>
      </Card>
      <div className="mt-4 grid gap-4 lg:grid-cols-4">
        {[
          ["CRUD tests", "86", FileJson2, "green"],
          ["Auth tests", "24", KeyRound, "cyan"],
          ["Validation tests", "112", Shield, "amber"],
          ["Load scenarios", "9", Zap, "green"]
        ].map(([label, value, Icon, tone]) => (
          <Card key={label as string}>
            <CardContent className="p-5">
              <Icon className="h-5 w-5 text-primary" />
              <div className="mt-4 text-3xl font-semibold">{value as string}</div>
              <div className="mt-1 flex items-center justify-between text-sm text-muted-foreground">
                {label as string}
                <Badge tone={tone as "green" | "cyan" | "amber"}>ready</Badge>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Generated request matrix</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="text-muted-foreground">
                <tr className="border-b border-border">
                  <th className="py-3">Endpoint</th>
                  <th className="py-3">Tests</th>
                  <th className="py-3">Risk</th>
                  <th className="py-3">Status</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ["POST /auth/login", "success, invalid password, lockout, MFA", "High", "Generated"],
                  ["GET /cart", "empty cart, stale token, tenant scope", "Medium", "Generated"],
                  ["POST /orders", "valid order, invalid payment, inventory race", "High", "Queued"],
                  ["PATCH /users/:id", "RBAC, validation, audit log", "Medium", "Generated"]
                ].map(([endpoint, tests, risk, status]) => (
                  <tr key={endpoint} className="border-b border-border/70">
                    <td className="py-3 font-medium">{endpoint}</td>
                    <td className="py-3 text-muted-foreground">{tests}</td>
                    <td className="py-3"><Badge tone={risk === "High" ? "red" : "amber"}>{risk}</Badge></td>
                    <td className="py-3 text-muted-foreground">{status}</td>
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
