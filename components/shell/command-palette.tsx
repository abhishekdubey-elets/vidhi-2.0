"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import {
  ArrowRight,
  Boxes,
  CornerDownLeft,
  LogOut,
  Monitor,
  Moon,
  Search,
  Sun
} from "lucide-react";
import { cn } from "@/lib/utils";
import { navItems } from "@/data/navigation";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { useTheme } from "@/components/providers/theme-provider";
import { Avatar } from "@/components/ui/avatar";
import { Kbd } from "@/components/ui/kbd";
import { Dialog, DialogContent } from "@/components/ui/dialog";

type Command = {
  id: string;
  label: string;
  description?: string;
  group: string;
  icon: React.ElementType;
  keywords: string[];
  shortcut?: string;
  run: () => void;
};

/**
 * Subsequence match, the same rule editors use for "go to file": every query
 * character must appear in order. Scores exact and prefix matches higher so
 * "dash" ranks Dashboard above a mid-word coincidence.
 */
function score(query: string, text: string): number {
  const needle = query.toLowerCase();
  const haystack = text.toLowerCase();

  if (!needle) return 1;
  if (haystack === needle) return 1000;
  if (haystack.startsWith(needle)) return 500;

  const index = haystack.indexOf(needle);
  if (index >= 0) return 250 - index;

  let cursor = 0;
  let matched = 0;
  for (const char of needle) {
    const found = haystack.indexOf(char, cursor);
    if (found === -1) return 0;
    // Consecutive characters are a stronger signal than scattered ones.
    matched += found === cursor ? 3 : 1;
    cursor = found + 1;
  }
  return matched;
}

export function CommandPalette({
  open,
  onOpenChange
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const { projects, project, selectProject, signOut } = useWorkspace();
  const { setTheme, resolvedTheme } = useTheme();

  const [query, setQuery] = React.useState("");
  const [activeIndex, setActiveIndex] = React.useState(0);
  const listRef = React.useRef<HTMLDivElement>(null);

  const commands = React.useMemo<Command[]>(() => {
    const navigate: Command[] = navItems.map((item) => ({
      id: `nav:${item.href}`,
      label: item.label,
      description: item.description,
      group: "Navigate",
      icon: item.icon,
      keywords: item.keywords ?? [],
      shortcut: item.shortcut,
      run: () => router.push(item.href as Route)
    }));

    const projectCommands: Command[] = projects
      .filter((candidate) => candidate.id !== project?.id)
      .map((candidate) => ({
        id: `project:${candidate.id}`,
        label: candidate.name,
        description: candidate.base_url ?? "Switch to this project",
        group: "Switch project",
        icon: Boxes,
        keywords: ["project", "switch", candidate.name],
        run: () => selectProject(candidate.id)
      }));

    const actions: Command[] = [
      {
        id: "theme:light",
        label: "Switch to light theme",
        group: "Preferences",
        icon: Sun,
        keywords: ["theme", "light", "appearance", "bright"],
        run: () => setTheme("light")
      },
      {
        id: "theme:dark",
        label: "Switch to dark theme",
        group: "Preferences",
        icon: Moon,
        keywords: ["theme", "dark", "appearance", "night"],
        run: () => setTheme("dark")
      },
      {
        id: "theme:system",
        label: "Match system theme",
        group: "Preferences",
        icon: Monitor,
        keywords: ["theme", "system", "auto", "appearance"],
        run: () => setTheme("system")
      },
      {
        id: "session:signout",
        label: "Sign out",
        group: "Account",
        icon: LogOut,
        keywords: ["logout", "sign out", "leave", "exit"],
        run: signOut
      }
    ].filter((action) => !(action.id === `theme:${resolvedTheme}`));

    return [...navigate, ...projectCommands, ...actions];
  }, [router, projects, project, selectProject, setTheme, resolvedTheme, signOut]);

  const results = React.useMemo(() => {
    const needle = query.trim();
    if (!needle) return commands;

    return commands
      .map((command) => {
        const best = Math.max(
          score(needle, command.label) * 2,
          score(needle, command.description ?? "") * 0.5,
          ...command.keywords.map((keyword) => score(needle, keyword))
        );
        return { command, best };
      })
      .filter((entry) => entry.best > 0)
      .sort((a, b) => b.best - a.best)
      .map((entry) => entry.command);
  }, [commands, query]);

  const grouped = React.useMemo(() => {
    const map = new Map<string, Command[]>();
    results.forEach((command) => {
      const list = map.get(command.group) ?? [];
      list.push(command);
      map.set(command.group, list);
    });
    return Array.from(map.entries());
  }, [results]);

  // Flattened in render order so arrow keys traverse groups seamlessly.
  const flat = React.useMemo(() => grouped.flatMap(([, items]) => items), [grouped]);

  React.useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  React.useEffect(() => {
    if (open) setQuery("");
  }, [open]);

  const runCommand = React.useCallback(
    (command: Command) => {
      onOpenChange(false);
      // Let the dialog close before navigating so focus restoration lands right.
      window.setTimeout(() => command.run(), 0);
    },
    [onOpenChange]
  );

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((current) => (current + 1) % Math.max(flat.length, 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) => (current - 1 + flat.length) % Math.max(flat.length, 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const command = flat[activeIndex];
      if (command) runCommand(command);
    }
  };

  // Keep the highlighted row inside the scroll viewport.
  React.useEffect(() => {
    const node = listRef.current?.querySelector(`[data-index="${activeIndex}"]`);
    node?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  let flatIndex = -1;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="lg"
        hideClose
        className="top-[15%] translate-y-0 overflow-hidden p-0"
        onKeyDown={onKeyDown}
        aria-label="Command palette"
      >
        <div className="flex items-center gap-3 border-b border-border px-4">
          <Search className="size-4 shrink-0 text-subtle-foreground" aria-hidden />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search screens, projects and actions…"
            aria-label="Search commands"
            className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle-foreground"
          />
          <Kbd keys="esc" />
        </div>

        <div ref={listRef} className="max-h-[22rem] overflow-y-auto p-2">
          {flat.length === 0 ? (
            <div className="px-3 py-10 text-center">
              <p className="text-sm text-muted-foreground">No matches for “{query}”</p>
              <p className="mt-1 text-xs text-subtle-foreground">Try a screen name, project or action.</p>
            </div>
          ) : (
            grouped.map(([group, items]) => (
              <div key={group} className="mb-1.5 last:mb-0">
                <p className="px-2.5 py-1.5 text-2xs font-semibold uppercase tracking-wider text-subtle-foreground">
                  {group}
                </p>
                {items.map((command) => {
                  flatIndex += 1;
                  const index = flatIndex;
                  const active = index === activeIndex;
                  return (
                    <button
                      key={command.id}
                      type="button"
                      data-index={index}
                      onMouseMove={() => setActiveIndex(index)}
                      onClick={() => runCommand(command)}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left transition-colors",
                        active ? "bg-surface-3 text-foreground" : "text-muted-foreground"
                      )}
                    >
                      {command.group === "Switch project" ? (
                        <Avatar name={command.label} size="sm" square />
                      ) : (
                        <span
                          className={cn(
                            "grid size-6 shrink-0 place-items-center rounded",
                            active ? "bg-primary/12 text-primary" : "text-subtle-foreground"
                          )}
                        >
                          <command.icon className="size-3.5" aria-hidden />
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-foreground">{command.label}</span>
                        {command.description ? (
                          <span className="block truncate text-2xs text-subtle-foreground">
                            {command.description}
                          </span>
                        ) : null}
                      </span>
                      {command.shortcut ? (
                        <span className="shrink-0 text-2xs text-subtle-foreground">{command.shortcut}</span>
                      ) : null}
                      {active ? (
                        <ArrowRight className="size-3.5 shrink-0 text-subtle-foreground" aria-hidden />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border bg-surface-2 px-4 py-2.5 text-2xs text-subtle-foreground">
          <span className="flex items-center gap-3">
            <span className="flex items-center gap-1.5">
              <Kbd keys={["up", "down"]} /> navigate
            </span>
            <span className="flex items-center gap-1.5">
              <CornerDownLeft className="size-3" aria-hidden /> select
            </span>
          </span>
          <span>
            {flat.length} {flat.length === 1 ? "result" : "results"}
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
