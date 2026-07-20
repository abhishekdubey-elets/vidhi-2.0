"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { usePathname } from "next/navigation";
import {
  ChevronRight,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Plus,
  Search,
  Settings,
  Sparkles,
  Sun,
  UserCircle
} from "lucide-react";
import { cn } from "@/lib/utils";
import { findNavItem, findNavSection } from "@/data/navigation";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { useTheme } from "@/components/providers/theme-provider";
import { ActivityPanel } from "@/components/shell/activity-panel";
import { SyncStatus } from "@/components/shell/sync-status";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import {
  Dropdown,
  DropdownContent,
  DropdownItem,
  DropdownLabel,
  DropdownRadioGroup,
  DropdownRadioItem,
  DropdownSeparator,
  DropdownTrigger
} from "@/components/ui/dropdown";

export function Topbar({
  onOpenCommandPalette,
  onOpenMobileNav
}: {
  onOpenCommandPalette: () => void;
  onOpenMobileNav: () => void;
}) {
  const pathname = usePathname();
  const { user, project, signOut } = useWorkspace();
  const { theme, setTheme, resolvedTheme } = useTheme();

  const section = findNavSection(pathname);
  const item = findNavItem(pathname);

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-border bg-[hsl(var(--topbar))] px-3 backdrop-blur-md md:px-5">
      <Button
        variant="ghost"
        size="icon-sm"
        className="lg:hidden"
        onClick={onOpenMobileNav}
        aria-label="Open navigation"
      >
        <Menu />
      </Button>

      {/* Breadcrumbs */}
      <nav aria-label="Breadcrumb" className="hidden min-w-0 flex-1 items-center gap-1.5 text-sm sm:flex">
        {project ? (
          <>
            <Link
              href={"/dashboard" as Route}
              className="truncate text-muted-foreground transition hover:text-foreground"
            >
              {project.name}
            </Link>
            <ChevronRight className="size-3.5 shrink-0 text-subtle-foreground" aria-hidden />
          </>
        ) : null}
        {section && section.label !== "Overview" ? (
          <>
            <span className="hidden truncate text-muted-foreground md:inline">{section.label}</span>
            <ChevronRight className="hidden size-3.5 shrink-0 text-subtle-foreground md:inline" aria-hidden />
          </>
        ) : null}
        <span className="truncate font-medium text-foreground" aria-current="page">
          {item?.label ?? "QAutoAI"}
        </span>
      </nav>

      <div className="flex flex-1 items-center justify-end gap-1.5 sm:flex-none">
        {/* Search trigger — the palette owns the actual searching. */}
        <button
          type="button"
          onClick={onOpenCommandPalette}
          className={cn(
            "group hidden items-center gap-2 rounded-md border border-border bg-surface-2 py-1.5 pl-2.5 pr-2",
            "text-sm text-subtle-foreground transition hover:border-border-strong hover:bg-surface-3 md:flex"
          )}
        >
          <Search className="size-3.5" aria-hidden />
          <span className="w-32 text-left lg:w-44">Search…</span>
          <Kbd keys={["mod", "K"]} />
        </button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="md:hidden"
          onClick={onOpenCommandPalette}
          aria-label="Search"
        >
          <Search />
        </Button>

        <SyncStatus />

        {/* Quick create */}
        <Dropdown>
          <DropdownTrigger asChild>
            <Button size="sm" className="gap-1.5">
              <Plus />
              <span className="hidden sm:inline">Create</span>
            </Button>
          </DropdownTrigger>
          <DropdownContent align="end" className="w-56">
            <DropdownLabel>Start something</DropdownLabel>
            <DropdownItem asChild>
              <Link href={"/generator" as Route}>
                <Sparkles />
                Generate tests with AI
              </Link>
            </DropdownItem>
            <DropdownItem asChild>
              <Link href={"/scanner" as Route}>
                <Search />
                Scan a website
              </Link>
            </DropdownItem>
            <DropdownItem asChild>
              <Link href={"/api-testing" as Route}>
                <Plus />
                Import an OpenAPI spec
              </Link>
            </DropdownItem>
            <DropdownSeparator />
            <DropdownItem asChild>
              <Link href={"/projects" as Route}>
                <Plus />
                New project
              </Link>
            </DropdownItem>
          </DropdownContent>
        </Dropdown>

        <ActivityPanel />

        {/* Account */}
        <Dropdown>
          <DropdownTrigger asChild>
            <button
              type="button"
              aria-label="Account menu"
              className="grid size-9 place-items-center rounded-md transition hover:bg-surface-3 data-[state=open]:bg-surface-3"
            >
              {user ? (
                <Avatar name={user.name || user.email} size="md" />
              ) : (
                <UserCircle className="size-5 text-muted-foreground" />
              )}
            </button>
          </DropdownTrigger>
          <DropdownContent align="end" className="w-64">
            {user ? (
              <>
                <div className="flex items-center gap-2.5 px-2.5 py-2">
                  <Avatar name={user.name || user.email} size="lg" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">{user.name || user.email}</p>
                    <p className="truncate text-2xs text-subtle-foreground">{user.email}</p>
                  </div>
                </div>
                <DropdownSeparator />
              </>
            ) : null}

            <DropdownLabel>Theme</DropdownLabel>
            <DropdownRadioGroup value={theme} onValueChange={(value) => setTheme(value as typeof theme)}>
              <DropdownRadioItem value="light">
                <Sun />
                Light
              </DropdownRadioItem>
              <DropdownRadioItem value="dark">
                <Moon />
                Dark
              </DropdownRadioItem>
              <DropdownRadioItem value="system">
                <Monitor />
                System
                <span className="ml-auto text-2xs text-subtle-foreground">{resolvedTheme}</span>
              </DropdownRadioItem>
            </DropdownRadioGroup>

            <DropdownSeparator />
            <DropdownItem asChild>
              <Link href={"/settings" as Route}>
                <Settings />
                Settings
              </Link>
            </DropdownItem>
            <DropdownItem destructive onSelect={signOut}>
              <LogOut />
              Sign out
            </DropdownItem>
          </DropdownContent>
        </Dropdown>
      </div>
    </header>
  );
}
