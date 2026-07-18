import { KeyRound, Languages, LockKeyhole, Receipt, Users } from "lucide-react";
import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { roles } from "@/data/platform";

export default function SettingsPage() {
  return (
    <>
      <PageHeading
        eyebrow="SaaS operations"
        title="Manage organization, access, usage, billing, and integrations."
        description="QAutoAI includes RBAC, API keys, audit logs, activity history, notifications, subscription plans, usage limits, and multi-language controls."
        action={<Button>Invite member</Button>}
      />
      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Team roles</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {roles.map((role, index) => (
              <div key={role} className="flex items-center justify-between rounded-lg border border-border bg-white/[0.03] p-3">
                <span className="flex items-center gap-3 text-sm">
                  <Users className="h-4 w-4 text-primary" />
                  {role}
                </span>
                <Badge tone={index === 0 ? "green" : "neutral"}>{index === 0 ? "Owner" : "RBAC"}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Integrations</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-2">
            {["GitHub", "GitLab", "Bitbucket", "Jenkins", "Azure DevOps", "Jira", "Slack", "AWS S3"].map((item, index) => (
              <div key={item} className="rounded-lg border border-border bg-white/[0.03] p-4">
                <div className="flex items-center justify-between">
                  <span className="font-medium">{item}</span>
                  <Badge tone={index < 3 ? "green" : "neutral"}>{index < 3 ? "Connected" : "Ready"}</Badge>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-4">
        {[
          ["API keys", "Rotate and scope tokens", KeyRound],
          ["Billing", "Stripe subscription portal", Receipt],
          ["Audit logs", "Every sensitive action", LockKeyhole],
          ["Language", "English, Hindi, Spanish", Languages]
        ].map(([title, copy, Icon]) => (
          <Card key={title as string}>
            <CardContent className="p-5">
              <Icon className="h-5 w-5 text-primary" />
              <h3 className="mt-4 font-semibold">{title as string}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{copy as string}</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </>
  );
}
