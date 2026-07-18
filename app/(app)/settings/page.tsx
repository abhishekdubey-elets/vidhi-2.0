import { PageHeading } from "@/components/page-heading";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { apiFetch, apiStateMessage, type Integration, type User } from "@/lib/api";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const [usersResult, integrationsResult] = await Promise.all([
    apiFetch<User[]>("/users"),
    apiFetch<Integration[]>("/integrations")
  ]);

  if (!usersResult.ok) return <EmptyState {...apiStateMessage(usersResult)!} />;
  if (!integrationsResult.ok) return <EmptyState {...apiStateMessage(integrationsResult)!} />;

  return (
    <>
      <PageHeading
        eyebrow="SaaS operations"
        title="Organization settings"
        description="Users and integrations are loaded from the authenticated organization in PostgreSQL."
      />
      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Users</CardTitle>
          </CardHeader>
          <CardContent>
            {usersResult.data.length === 0 ? (
              <EmptyState title="No users" description="Provision users and organization memberships before they appear here." />
            ) : (
              <div className="space-y-3">
                {usersResult.data.map((user) => (
                  <div key={user.id} className="flex items-center justify-between rounded-lg border border-border bg-white/[0.03] p-3">
                    <span>
                      <span className="block text-sm font-medium">{user.name ?? user.email}</span>
                      <span className="text-xs text-muted-foreground">{user.email}</span>
                    </span>
                    <Badge tone={user.disabled ? "red" : "green"}>{user.disabled ? "Disabled" : "Active"}</Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Integrations</CardTitle>
          </CardHeader>
          <CardContent>
            {integrationsResult.data.length === 0 ? (
              <EmptyState title="No integrations" description="Connect integrations through the backend API before they appear here." />
            ) : (
              <div className="space-y-3">
                {integrationsResult.data.map((integration) => (
                  <div key={integration.id} className="flex items-center justify-between rounded-lg border border-border bg-white/[0.03] p-3">
                    <span className="text-sm font-medium">{integration.provider}</span>
                    <Badge tone={integration.enabled ? "green" : "neutral"}>{integration.enabled ? "Enabled" : "Disabled"}</Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
