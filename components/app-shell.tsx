"use client";

import Link from "next/link";
import type { Route } from "next";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Bell, Command, Menu, Search, ShieldCheck, Sparkles, UserCircle } from "lucide-react";
import { navItems } from "@/data/platform";
import { apiBaseUrl, getStoredAuthSession } from "@/lib/auth-client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

type Project = { id: string; name: string };

type StoredUser = {
  name?: string | null;
  email?: string | null;
  organizationName?: string | null;
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [projectName, setProjectName] = useState<string | null>(null);
  const [organizationName, setOrganizationName] = useState<string | null>(null);
  const [accountName, setAccountName] = useState<string | null>(null);

  useEffect(() => {
    const { accessToken, organizationId, projectId } = getStoredAuthSession();
    const storedUser = localStorage.getItem("qautoai.user");
    if (storedUser) {
      try {
        const user = JSON.parse(storedUser) as StoredUser;
        setOrganizationName(user.organizationName ?? null);
        setAccountName(user.name || user.email || null);
      } catch {
        localStorage.removeItem("qautoai.user");
      }
    }
    if (!accessToken || !organizationId) return;
    const requestAccessToken = accessToken;
    const requestOrganizationId = organizationId;

    async function loadProject() {
      try {
        const response = await fetch(`${apiBaseUrl}/projects`, {
          headers: {
            accept: "application/json",
            authorization: `Bearer ${requestAccessToken}`,
            "x-qautoai-organization-id": requestOrganizationId
          }
        });
        if (!response.ok) return;
        const projects = (await response.json()) as Project[];
        const selectedProject = projects.find((project) => project.id === projectId) ?? projects[0];
        setProjectName(selectedProject?.name ?? null);
      } catch {
        // The routed pages render their own API error state when backend data is unavailable.
      }
    }

    void loadProject();
  }, []);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-72 border-r border-border bg-[#07100f]/96 px-4 py-5 lg:block">
        <Link href="/" className="flex items-center gap-3 px-2">
          <span className="grid h-10 w-10 place-items-center rounded-md bg-primary text-primary-foreground">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <span>
            <span className="block text-lg font-semibold">QAutoAI</span>
            <span className="text-xs text-muted-foreground">Autonomous QA engineer</span>
          </span>
        </Link>

        <div className="mt-6 flex items-center gap-2 rounded-lg border border-border bg-white/[0.04] px-3 py-2 text-sm text-muted-foreground">
          <Search className="h-4 w-4" />
          <span className="flex-1">Search project</span>
          <Command className="h-3.5 w-3.5" />
        </div>

        <nav className="mt-6 space-y-1">
          {navItems.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href as Route}
                className={cn(
                  "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm text-muted-foreground transition hover:bg-white/[0.06] hover:text-foreground",
                  active && "bg-primary/12 text-primary"
                )}
              >
                <item.icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="absolute inset-x-4 bottom-5 rounded-lg border border-primary/20 bg-primary/10 p-4">
          <div className="flex items-center gap-2 text-sm font-medium text-primary">
            <Sparkles className="h-4 w-4" />
            AI agent
          </div>
          <p className="mt-2 text-xs leading-5 text-muted-foreground">
            Autonomous execution is available after an approved AI provider and execution worker are connected.
          </p>
        </div>
      </aside>

      <main className="lg:pl-72">
        <header className="sticky top-0 z-20 border-b border-border bg-background/82 px-4 py-3 backdrop-blur md:px-8">
          <div className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-2">
              <details className="relative lg:hidden">
                <summary className="flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-md text-muted-foreground transition hover:bg-white/[0.06] hover:text-foreground [&::-webkit-details-marker]:hidden" aria-label="Open navigation">
                  <Menu className="h-5 w-5" />
                </summary>
                <nav className="absolute left-0 top-12 z-40 max-h-[calc(100vh-5rem)] w-64 overflow-y-auto rounded-md border border-border bg-[#07100f] p-2 shadow-xl">
                  {navItems.map((item) => {
                    const active = pathname === item.href;
                    return (
                      <Link
                        key={item.href}
                        href={item.href as Route}
                        className={cn(
                          "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm text-muted-foreground transition hover:bg-white/[0.06] hover:text-foreground",
                          active && "bg-primary/12 text-primary"
                        )}
                      >
                        <item.icon className="h-4 w-4" />
                        {item.label}
                      </Link>
                    );
                  })}
                </nav>
              </details>
              <div className="min-w-0">
                <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground">Enterprise QA Cloud</p>
                <h1 className="max-w-[15rem] truncate text-lg font-semibold">{projectName ?? organizationName ?? "QAutoAI workspace"}</h1>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="icon" aria-label="Notifications">
                <Bell className="h-4 w-4" />
              </Button>
              <div className="grid h-9 w-9 place-items-center rounded-md bg-white/[0.08]" aria-label={accountName ?? "Account"} title={accountName ?? "Account"}>
                <UserCircle className="h-5 w-5 text-muted-foreground" />
              </div>
            </div>
          </div>
        </header>
        <div className="px-4 py-6 md:px-8">{children}</div>
      </main>
    </div>
  );
}
