"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { usePathname } from "next/navigation";
import { PanelLeftClose, PanelLeftOpen, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { navSections } from "@/data/navigation";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { ProjectSwitcher } from "@/components/shell/project-switcher";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Tooltip } from "@/components/ui/tooltip";
import { humanizeToken } from "@/lib/format";

const COLLAPSE_KEY = "qautoai.sidebarCollapsed";

export function useSidebarCollapsed() {
  const [collapsed, setCollapsed] = React.useState(false);

  React.useEffect(() => {
    setCollapsed(localStorage.getItem(COLLAPSE_KEY) === "true");
  }, []);

  const toggle = React.useCallback(() => {
    setCollapsed((current) => {
      const next = !current;
      localStorage.setItem(COLLAPSE_KEY, String(next));
      return next;
    });
  }, []);

  return { collapsed, toggle };
}

export function Sidebar({
  collapsed,
  onToggle,
  className
}: {
  collapsed: boolean;
  onToggle: () => void;
  className?: string;
}) {
  const pathname = usePathname();
  const { user, projects } = useWorkspace();

  // A collapsed rail temporarily expands while the pointer is over it, so
  // navigating does not require committing to the wide layout.
  const [hovered, setHovered] = React.useState(false);
  const expanded = !collapsed || hovered;

  return (
    <aside
      onMouseEnter={() => collapsed && setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={cn(
        "flex h-full flex-col border-r border-border bg-sidebar",
        "transition-[width] duration-200 ease-out-expo",
        expanded ? "w-64" : "w-[4.25rem]",
        // While hover-expanded the rail floats above content instead of pushing it.
        collapsed && hovered && "absolute inset-y-0 left-0 z-40 shadow-xl",
        className
      )}
    >
      {/* Brand */}
      <div className={cn("flex h-14 shrink-0 items-center gap-2.5 border-b border-border px-3")}>
        <Link href="/dashboard" className="flex min-w-0 items-center gap-2.5" aria-label="QAutoAI home">
          <span className="grid size-8 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground shadow-sm">
            <ShieldCheck className="size-4" />
          </span>
          {expanded ? (
            <span className="min-w-0 animate-fade-in">
              <span className="block truncate text-sm font-semibold tracking-tight">QAutoAI</span>
              <span className="block truncate text-2xs text-subtle-foreground">QA automation platform</span>
            </span>
          ) : null}
        </Link>
        {expanded ? (
          <button
            type="button"
            onClick={onToggle}
            aria-label={collapsed ? "Pin sidebar open" : "Collapse sidebar"}
            className="ml-auto grid size-7 shrink-0 place-items-center rounded-md text-subtle-foreground transition hover:bg-surface-3 hover:text-foreground"
          >
            {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </button>
        ) : null}
      </div>

      {/* Project switcher */}
      <div className={cn("shrink-0 border-b border-border p-3", !expanded && "flex justify-center px-2")}>
        <ProjectSwitcher collapsed={!expanded} />
      </div>

      {/* Navigation */}
      <nav className="min-h-0 flex-1 space-y-4 overflow-y-auto px-2 py-3 no-scrollbar" aria-label="Main">
        {navSections.map((section) => (
          <div key={section.label}>
            {expanded ? (
              <p className="px-2.5 pb-1.5 text-2xs font-semibold uppercase tracking-wider text-subtle-foreground animate-fade-in">
                {section.label}
              </p>
            ) : (
              <div className="mx-auto mb-2 h-px w-6 bg-border" aria-hidden />
            )}

            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                const link = (
                  <Link
                    href={item.href as Route}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group relative flex items-center gap-2.5 rounded-md text-sm transition-colors duration-150",
                      expanded ? "px-2.5 py-2" : "justify-center px-0 py-2",
                      active
                        ? "bg-primary/10 font-medium text-primary"
                        : "text-muted-foreground hover:bg-surface-3 hover:text-foreground"
                    )}
                  >
                    {/* Active rail marker */}
                    {active ? (
                      <span
                        className="absolute inset-y-1 left-0 w-0.5 rounded-full bg-primary"
                        aria-hidden
                      />
                    ) : null}
                    <item.icon className="size-4 shrink-0" aria-hidden />
                    {expanded ? <span className="truncate animate-fade-in">{item.label}</span> : null}
                  </Link>
                );

                return (
                  <li key={item.href}>
                    {expanded ? link : <Tooltip content={item.label} side="right">{link}</Tooltip>}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Workspace footer — real plan and counts only, no invented quota. */}
      <div className="shrink-0 border-t border-border p-3">
        {expanded ? (
          <div className="rounded-lg border border-border bg-surface-2 p-3 animate-fade-in">
            <div className="flex items-center gap-2.5">
              <Avatar name={user?.organizationName} size="sm" square />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium">{user?.organizationName ?? "Workspace"}</p>
                <p className="truncate text-2xs text-subtle-foreground">
                  {projects.length} {projects.length === 1 ? "project" : "projects"}
                </p>
              </div>
            </div>
            {user?.organizationPlan ? (
              <div className="mt-2.5 flex items-center justify-between gap-2">
                <Badge tone="primary" size="sm">
                  {humanizeToken(user.organizationPlan)} plan
                </Badge>
                <Link
                  href={"/settings" as Route}
                  className="text-2xs text-muted-foreground transition hover:text-foreground"
                >
                  Manage
                </Link>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2">
            <Tooltip content={user?.organizationName ?? "Workspace"} side="right">
              <Avatar name={user?.organizationName} size="md" square />
            </Tooltip>
            <button
              type="button"
              onClick={onToggle}
              aria-label="Expand sidebar"
              className="grid size-7 place-items-center rounded-md text-subtle-foreground transition hover:bg-surface-3 hover:text-foreground"
            >
              <PanelLeftOpen className="size-4" />
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
