"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { usePathname, useRouter } from "next/navigation";
import { ShieldCheck, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { navSections } from "@/data/navigation";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { WorkspaceProvider } from "@/components/providers/workspace-provider";
import { ToastProvider } from "@/components/ui/toast";
import { Sidebar, useSidebarCollapsed } from "@/components/shell/sidebar";
import { Topbar } from "@/components/shell/topbar";
import { CommandPalette } from "@/components/shell/command-palette";
import { useHotkeys, useSequenceHotkeys } from "@/hooks/use-hotkeys";

/**
 * Application chrome: sidebar, top bar, command palette and global shortcuts.
 * Providers are mounted here so every product route shares one workspace
 * context and one toast queue.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <WorkspaceProvider>
        <ToastProvider>
          <ShellLayout>{children}</ShellLayout>
        </ToastProvider>
      </WorkspaceProvider>
    </ThemeProvider>
  );
}

function ShellLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { collapsed, toggle } = useSidebarCollapsed();

  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);

  // Route changes should always dismiss the mobile drawer.
  React.useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname]);

  useHotkeys([
    { key: "k", mod: true, allowInInput: true, handler: () => setPaletteOpen((open) => !open) },
    { key: "/", handler: () => setPaletteOpen(true) },
    { key: "b", mod: true, handler: toggle }
  ]);

  useSequenceHotkeys("g", {
    d: () => router.push("/dashboard" as Route),
    a: () => router.push("/generator" as Route),
    w: () => router.push("/scanner" as Route),
    p: () => router.push("/api-testing" as Route),
    r: () => router.push("/repository-analysis" as Route),
    e: () => router.push("/executions" as Route),
    s: () => router.push("/settings" as Route)
  });

  return (
    <div className="flex h-screen overflow-hidden bg-background text-foreground">
      {/* Keyboard users land here first. */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <div className="relative hidden lg:block">
        <Sidebar collapsed={collapsed} onToggle={toggle} />
      </div>

      {/* Mobile navigation drawer */}
      {mobileNavOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            onClick={() => setMobileNavOpen(false)}
            className="absolute inset-0 bg-black/55 backdrop-blur-sm animate-fade-in"
          />
          <div className="absolute inset-y-0 left-0 flex w-72 flex-col border-r border-border bg-sidebar animate-slide-in-left">
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-border px-3">
              <Link href={"/dashboard" as Route} className="flex items-center gap-2.5">
                <span className="grid size-8 place-items-center rounded-md bg-primary text-primary-foreground">
                  <ShieldCheck className="size-4" />
                </span>
                <span className="text-sm font-semibold">QAutoAI</span>
              </Link>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation"
                className="grid size-8 place-items-center rounded-md text-muted-foreground transition hover:bg-surface-3 hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>
            <nav className="flex-1 space-y-4 overflow-y-auto px-2 py-3" aria-label="Mobile">
              {navSections.map((section) => (
                <div key={section.label}>
                  <p className="px-2.5 pb-1.5 text-2xs font-semibold uppercase tracking-wider text-subtle-foreground">
                    {section.label}
                  </p>
                  <ul className="space-y-0.5">
                    {section.items.map((item) => {
                      const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                      return (
                        <li key={item.href}>
                          <Link
                            href={item.href as Route}
                            aria-current={active ? "page" : undefined}
                            className={cn(
                              "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition",
                              active
                                ? "bg-primary/10 font-medium text-primary"
                                : "text-muted-foreground hover:bg-surface-3 hover:text-foreground"
                            )}
                          >
                            <item.icon className="size-4 shrink-0" aria-hidden />
                            {item.label}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </nav>
          </div>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          onOpenCommandPalette={() => setPaletteOpen(true)}
          onOpenMobileNav={() => setMobileNavOpen(true)}
        />
        <main id="main-content" className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[100rem] px-4 py-5 md:px-6 md:py-6">{children}</div>
        </main>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  );
}
