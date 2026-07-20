"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import {
  Building2,
  CreditCard,
  Files,
  KeyRound,
  Monitor,
  Moon,
  Palette,
  Plug,
  ScrollText,
  Shield,
  Sun,
  UserRound,
  Users,
  Webhook
} from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { useTheme } from "@/components/providers/theme-provider";
import { useQuery } from "@/hooks/use-query";
import { useDataTable } from "@/hooks/use-data-table";
import { keys, listUsers } from "@/lib/api/endpoints";
import type { Role, User } from "@/lib/api/types";
import { DataState, isBlocked } from "@/components/data-state";
import { PageHeading } from "@/components/page-heading";
import { EmptyState, NotWiredState } from "@/components/empty-state";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SearchInput } from "@/components/ui/input";
import { SkeletonList } from "@/components/ui/skeleton";
import { Table, TableWrap, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { formatDate, formatNumber, formatRelativeTime, humanizeToken } from "@/lib/format";

/**
 * Workspace settings.
 *
 * Members, roles and appearance are backed by real data. API keys, audit logs,
 * webhooks, sessions and billing have database tables but no routes exposing
 * them, so those panels state the missing endpoint instead of rendering a
 * convincing but empty management screen.
 */
export default function SettingsPage() {
  const { authenticated, user, role, projects, isLoading } = useWorkspace();

  const users = useQuery<User[]>(keys.users(), listUsers, { enabled: authenticated });

  const blockedProps = {
    authenticated,
    error: users.error,
    onRetry: users.refetch,
    entity: "settings"
  };
  const blocked = isBlocked(blockedProps);

  if (blocked && !isLoading) {
    return (
      <>
        <PageHeading eyebrow="Workspace" title="Settings" description="Organization and account settings." />
        <DataState {...blockedProps} />
      </>
    );
  }

  return (
    <>
      <PageHeading
        eyebrow="Workspace"
        title="Settings"
        description="Organization details, team membership, roles and appearance."
        meta={
          user ? (
            <>
              <Badge tone="primary" size="sm">
                {humanizeToken(role ?? "member")}
              </Badge>
              <span className="text-2xs text-subtle-foreground">
                Signed in as {user.email}
              </span>
            </>
          ) : null
        }
      />

      <Tabs defaultValue="workspace">
        <TabsList>
          <TabsTrigger value="workspace">
            <Building2 />
            Workspace
          </TabsTrigger>
          <TabsTrigger value="members" count={users.data?.length}>
            <Users />
            Members
          </TabsTrigger>
          <TabsTrigger value="roles">
            <Shield />
            Roles
          </TabsTrigger>
          <TabsTrigger value="appearance">
            <Palette />
            Appearance
          </TabsTrigger>
          <TabsTrigger value="security">
            <KeyRound />
            Security
          </TabsTrigger>
          <TabsTrigger value="billing">
            <CreditCard />
            Billing
          </TabsTrigger>
        </TabsList>

        {/* Workspace */}
        <TabsContent value="workspace" className="mt-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Organization</CardTitle>
                <CardDescription>
                  Set at signup. The API has no update route for organizations, so these are read-only.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="mb-4 flex items-center gap-3">
                  <Avatar name={user?.organizationName} size="xl" square />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{user?.organizationName ?? "—"}</p>
                    <p className="text-2xs text-subtle-foreground">
                      {formatNumber(projects.length)} {projects.length === 1 ? "project" : "projects"}
                    </p>
                  </div>
                </div>

                <dl className="divide-y divide-border rounded-lg border border-border">
                  <DetailRow label="Name" value={user?.organizationName ?? "—"} />
                  <DetailRow
                    label="Slug"
                    value={
                      user?.organizationSlug ? (
                        <code className="font-mono text-xs">{user.organizationSlug}</code>
                      ) : (
                        "—"
                      )
                    }
                  />
                  <DetailRow
                    label="Plan"
                    value={
                      <Badge tone="primary" size="sm">
                        {humanizeToken(user?.organizationPlan ?? "free")}
                      </Badge>
                    }
                  />
                  <DetailRow label="Your role" value={humanizeToken(role ?? "member")} />
                </dl>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Your account</CardTitle>
                <CardDescription>Details from your authenticated session.</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="mb-4 flex items-center gap-3">
                  <Avatar name={user?.name || user?.email} size="xl" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{user?.name || user?.email || "—"}</p>
                    <p className="truncate text-2xs text-subtle-foreground">{user?.email}</p>
                  </div>
                </div>

                <dl className="divide-y divide-border rounded-lg border border-border">
                  <DetailRow label="Name" value={user?.name || "Not set"} />
                  <DetailRow label="Email" value={user?.email ?? "—"} />
                  <DetailRow label="Role" value={humanizeToken(role ?? "member")} />
                </dl>

                <p className="mt-3 text-2xs leading-4 text-subtle-foreground">
                  Profile editing and password changes are not exposed by the API — there is no update
                  route for users.
                </p>
              </CardContent>
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader
                action={
                  <Link
                    href={"/integrations" as Route}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface-2 px-2.5 text-xs font-medium transition hover:bg-surface-3"
                  >
                    <Plug className="size-3.5" />
                    Manage
                  </Link>
                }
              >
                <CardTitle>Integrations</CardTitle>
                <CardDescription>
                  Source-control connections moved to their own screen.
                </CardDescription>
              </CardHeader>
            </Card>
          </div>
        </TabsContent>

        {/* Members */}
        <TabsContent value="members" className="mt-4">
          <MembersPanel users={users.data ?? []} loading={users.isLoading} currentEmail={user?.email} />
        </TabsContent>

        {/* Roles */}
        <TabsContent value="roles" className="mt-4">
          <RolesPanel currentRole={role} />
        </TabsContent>

        {/* Appearance */}
        <TabsContent value="appearance" className="mt-4">
          <AppearancePanel />
        </TabsContent>

        {/* Security */}
        <TabsContent value="security" className="mt-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <NotWiredState
              title="API keys"
              description="The api_keys table exists in the database, but no route creates, lists or revokes keys. Programmatic access currently uses the JWT issued at login."
              requirement="Needs: GET/POST/DELETE /api-keys"
            />
            <NotWiredState
              title="Audit log"
              description="A logs table is defined but nothing reads from it. Once an endpoint exposes it, role changes, connections and deletions will be listed here."
              requirement="Needs: GET /logs"
            />
            <NotWiredState
              title="Active sessions"
              description="Sessions are stateless JWTs with an expiry claim; the backend keeps no session registry, so there is nothing to list or revoke."
              requirement="Needs: session store + GET/DELETE /sessions"
            />
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Webhook className="size-4 text-muted-foreground" />
                  Webhooks
                </CardTitle>
                <CardDescription>Inbound provider events.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-xs leading-5 text-muted-foreground">
                  QAutoAI receives signed webhooks from GitHub and GitLab at{" "}
                  <code className="rounded bg-surface-3 px-1 py-0.5 font-mono text-2xs">
                    /webhooks/github
                  </code>{" "}
                  and{" "}
                  <code className="rounded bg-surface-3 px-1 py-0.5 font-mono text-2xs">
                    /webhooks/gitlab
                  </code>
                  . Deliveries are stored and de-duplicated, and the received count is shown on the
                  Integrations screen.
                </p>
                <p className="text-xs leading-5 text-muted-foreground">
                  Outbound webhooks and a per-delivery log are not available — no route lists individual
                  deliveries.
                </p>
                <Link
                  href={"/integrations" as Route}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface-2 px-2.5 text-xs font-medium transition hover:bg-surface-3"
                >
                  <Plug className="size-3.5" />
                  View delivery counts
                </Link>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Billing */}
        <TabsContent value="billing" className="mt-4">
          <div className="grid gap-4 lg:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle>Current plan</CardTitle>
                <CardDescription>From your organization record.</CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-semibold tracking-tight">
                  {humanizeToken(user?.organizationPlan ?? "free")}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  This is the plan value stored on the organization. Usage limits are not enforced by the
                  API.
                </p>
                <Link
                  href={"/pricing" as Route}
                  className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface-2 px-2.5 text-xs font-medium transition hover:bg-surface-3"
                >
                  <Files className="size-3.5" />
                  Compare plans
                </Link>
              </CardContent>
            </Card>

            <NotWiredState
              className="lg:col-span-2"
              title="Usage and invoices"
              description="Subscriptions and invoices have database tables with Stripe identifier columns, but no route exposes them and no payment provider is wired up. Rather than show a plausible-looking usage meter, this panel stays empty until billing is connected."
              requirement="Needs: GET /subscriptions · GET /invoices · Stripe webhook"
            />
          </div>
        </TabsContent>
      </Tabs>
    </>
  );
}

function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-3 py-2.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="min-w-0 truncate text-right text-xs font-medium">{value}</dd>
    </div>
  );
}

function MembersPanel({
  users,
  loading,
  currentEmail
}: {
  users: User[];
  loading: boolean;
  currentEmail?: string;
}) {
  const table = useDataTable<User, "email" | "created_at">({
    rows: users,
    getRowId: (row) => row.id,
    searchFields: (row) => [row.email, row.name],
    sortAccessors: {
      email: (row) => row.email,
      created_at: (row) => new Date(row.created_at).getTime()
    },
    initialSort: { key: "created_at", direction: "desc" },
    pageSize: 50
  });

  if (loading) return <SkeletonList rows={4} />;

  return (
    <Card className="overflow-hidden">
      <CardHeader
        action={
          <Badge tone="neutral" size="sm">
            {formatNumber(users.length)}
          </Badge>
        }
      >
        <CardTitle>Team members</CardTitle>
        <CardDescription>Everyone with a membership in this organization.</CardDescription>
      </CardHeader>

      <div className="border-b border-border p-3">
        <div className="max-w-xs">
          <SearchInput
            value={table.search}
            onChange={(event) => table.setSearch(event.target.value)}
            onClear={() => table.setSearch("")}
            placeholder="Search members…"
          />
        </div>
      </div>

      {users.length === 0 ? (
        <EmptyState
          bordered={false}
          compact
          kind="empty"
          icon={UserRound}
          title="No members returned"
          description="The organization has no listed members."
        />
      ) : table.rows.length === 0 ? (
        <EmptyState
          bordered={false}
          compact
          kind="search"
          title="No members match"
          description="Try a different name or email."
        />
      ) : (
        <TableWrap>
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Member</TH>
                <TH>Status</TH>
                <TH className="text-right">Joined</TH>
              </TR>
            </THead>
            <TBody>
              {table.rows.map((member) => (
                <TR key={member.id}>
                  <TD>
                    <div className="flex items-center gap-2.5">
                      <Avatar name={member.name || member.email} src={member.avatar_url} size="md" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-medium">
                            {member.name || member.email.split("@")[0]}
                          </span>
                          {member.email === currentEmail ? (
                            <Badge tone="primary" size="sm">
                              You
                            </Badge>
                          ) : null}
                        </div>
                        <span className="block truncate text-2xs text-subtle-foreground">
                          {member.email}
                        </span>
                      </div>
                    </div>
                  </TD>
                  <TD>
                    <Badge tone={member.disabled ? "neutral" : "success"} size="sm">
                      {member.disabled ? "Disabled" : "Active"}
                    </Badge>
                  </TD>
                  <TD className="text-right">
                    <span className="text-xs text-muted-foreground" title={formatDate(member.created_at)}>
                      {formatRelativeTime(member.created_at)}
                    </span>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </TableWrap>
      )}

      <div className="border-t border-border px-4 py-3">
        <p className="text-2xs leading-4 text-subtle-foreground">
          Per-member roles are not returned by <code className="font-mono">GET /users</code>, and there is
          no invite or role-change route. New members join by signing up against this organization.
        </p>
      </div>
    </Card>
  );
}

/**
 * The permission matrix below is not decorative — it mirrors the
 * `require_roles` guards actually enforced on the backend routes.
 */
const ROLE_MATRIX: { role: Role; label: string; description: string; can: string[]; cannot: string[] }[] = [
  {
    role: "admin",
    label: "Admin",
    description: "Full access. Signup always creates the first user as an admin.",
    can: [
      "Connect and reconnect providers",
      "Create and delete projects",
      "Create pipelines and release reports",
      "Generate tests, scan sites, import specs"
    ],
    cannot: []
  },
  {
    role: "manager",
    label: "Manager",
    description: "Everything an admin can do across projects and integrations.",
    can: [
      "Connect and reconnect providers",
      "Create and delete projects",
      "Create pipelines and release reports",
      "Generate tests, scan sites, import specs"
    ],
    cannot: []
  },
  {
    role: "qa_engineer",
    label: "QA engineer",
    description: "Full authoring access without organization-level control.",
    can: [
      "Create pipelines and release reports",
      "Generate tests, scan sites, import specs",
      "Create projects, executions and bug reports"
    ],
    cannot: ["Connect providers", "Delete projects"]
  },
  {
    role: "developer",
    label: "Developer",
    description: "Can author and run tests, but not publish pipelines or reports.",
    can: [
      "Generate tests, scan sites, import specs",
      "Create projects, executions and bug reports",
      "Attach and detach repositories"
    ],
    cannot: ["Connect providers", "Delete projects", "Create pipelines or release reports"]
  }
];

function RolesPanel({ currentRole }: { currentRole: Role | null }) {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {ROLE_MATRIX.map((entry) => (
          <Card
            key={entry.role}
            className={cn("p-4", entry.role === currentRole && "ring-1 ring-primary/40")}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">{entry.label}</h3>
              {entry.role === currentRole ? (
                <Badge tone="primary" size="sm">
                  Your role
                </Badge>
              ) : null}
            </div>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">{entry.description}</p>

            <ul className="mt-3 space-y-1.5">
              {entry.can.map((permission) => (
                <li key={permission} className="flex items-start gap-2 text-2xs">
                  <span className="mt-0.5 text-success" aria-hidden>
                    ✓
                  </span>
                  <span className="text-muted-foreground">{permission}</span>
                </li>
              ))}
              {entry.cannot.map((permission) => (
                <li key={permission} className="flex items-start gap-2 text-2xs">
                  <span className="mt-0.5 text-subtle-foreground" aria-hidden>
                    ✕
                  </span>
                  <span className="text-subtle-foreground line-through">{permission}</span>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>

      <Card>
        <CardContent className="flex items-start gap-2.5">
          <ScrollText className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <p className="text-xs leading-5 text-muted-foreground">
            This matrix reflects the role guards enforced on the API. Changing a member&apos;s role is not
            possible from the product yet — no update route exists for organization memberships.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

function AppearancePanel() {
  const { theme, setTheme, resolvedTheme } = useTheme();

  const options = [
    { value: "light" as const, label: "Light", icon: Sun, description: "Bright surfaces" },
    { value: "dark" as const, label: "Dark", icon: Moon, description: "Low-light surfaces" },
    { value: "system" as const, label: "System", icon: Monitor, description: "Follow your OS" }
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Theme</CardTitle>
        <CardDescription>
          Applied instantly and remembered on this device. Currently rendering in {resolvedTheme} mode.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid gap-3 sm:grid-cols-3">
          {options.map((option) => {
            const active = theme === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => setTheme(option.value)}
                aria-pressed={active}
                className={cn(
                  "rounded-lg border p-3 text-left transition",
                  active
                    ? "border-primary bg-primary/[0.06] ring-1 ring-primary/30"
                    : "border-border hover:border-border-strong hover:bg-surface-2"
                )}
              >
                <span
                  className={cn(
                    "grid size-8 place-items-center rounded-md",
                    active ? "bg-primary/12 text-primary" : "bg-surface-3 text-muted-foreground"
                  )}
                >
                  <option.icon className="size-4" aria-hidden />
                </span>
                <p className="mt-2.5 text-sm font-medium">{option.label}</p>
                <p className="text-2xs text-subtle-foreground">{option.description}</p>
              </button>
            );
          })}
        </div>

        <div className="mt-4 rounded-lg border border-border bg-surface-2 p-3">
          <p className="mb-2 text-2xs font-semibold uppercase tracking-wider text-subtle-foreground">
            Preview
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm">Primary</Button>
            <Button size="sm" variant="secondary">
              Secondary
            </Button>
            <Button size="sm" variant="ghost">
              Ghost
            </Button>
            <Badge tone="success">Passed</Badge>
            <Badge tone="danger">Failed</Badge>
            <Badge tone="warning">Queued</Badge>
            <Badge tone="info">Running</Badge>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
