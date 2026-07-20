"use client";

import * as React from "react";
import { Check, ChevronsUpDown, Clock, Plus, Search, Star } from "lucide-react";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { useFavoriteProjects, useRecentProjects } from "@/hooks/use-project-prefs";
import { Avatar } from "@/components/ui/avatar";
import { Dropdown, DropdownContent, DropdownLabel, DropdownSeparator, DropdownTrigger } from "@/components/ui/dropdown";
import { Skeleton } from "@/components/ui/skeleton";
import type { Project } from "@/lib/api/types";

/**
 * Project switcher with inline search, favourites and recents.
 *
 * Favourites are pinned above everything; recents fill the gap for workspaces
 * with more projects than fit on screen.
 */
export function ProjectSwitcher({ collapsed = false }: { collapsed?: boolean }) {
  const { projects, project, selectProject, isLoading } = useWorkspace();
  const { favorites, toggleFavorite, isFavorite } = useFavoriteProjects();
  const recents = useRecentProjects(project?.id ?? null);

  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const searchRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (open) {
      setQuery("");
      // Radix moves focus to the content; defer so we win the race.
      const timer = window.setTimeout(() => searchRef.current?.focus(), 40);
      return () => window.clearTimeout(timer);
    }
  }, [open]);

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return projects;
    return projects.filter(
      (candidate) =>
        candidate.name.toLowerCase().includes(needle) ||
        candidate.base_url?.toLowerCase().includes(needle)
    );
  }, [projects, query]);

  const favoriteProjects = filtered.filter((candidate) => favorites.includes(candidate.id));
  const recentProjects = filtered.filter(
    (candidate) => recents.includes(candidate.id) && !favorites.includes(candidate.id)
  );
  const otherProjects = filtered.filter(
    (candidate) => !favorites.includes(candidate.id) && !recents.includes(candidate.id)
  );

  if (isLoading && !project) {
    return collapsed ? (
      <Skeleton className="size-9 rounded-md" />
    ) : (
      <Skeleton className="h-11 w-full rounded-md" />
    );
  }

  const renderRow = (candidate: Project) => {
    const active = candidate.id === project?.id;
    return (
      <div
        key={candidate.id}
        className={cn(
          "group flex items-center gap-2 rounded-md pr-1 transition-colors",
          active ? "bg-primary/10" : "hover:bg-surface-3"
        )}
      >
        <button
          type="button"
          onClick={() => {
            selectProject(candidate.id);
            setOpen(false);
          }}
          className="flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2 text-left"
        >
          <Avatar name={candidate.name} size="sm" square />
          <span className="min-w-0 flex-1">
            <span className={cn("block truncate text-sm", active ? "font-medium text-primary" : "text-foreground")}>
              {candidate.name}
            </span>
            {candidate.base_url ? (
              <span className="block truncate text-2xs text-subtle-foreground">{candidate.base_url}</span>
            ) : null}
          </span>
          {active ? <Check className="size-3.5 shrink-0 text-primary" aria-hidden /> : null}
        </button>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            toggleFavorite(candidate.id);
          }}
          aria-label={isFavorite(candidate.id) ? `Unfavorite ${candidate.name}` : `Favorite ${candidate.name}`}
          className={cn(
            "grid size-6 shrink-0 place-items-center rounded transition",
            isFavorite(candidate.id)
              ? "text-warning"
              : "text-subtle-foreground opacity-0 group-hover:opacity-100 hover:text-foreground"
          )}
        >
          <Star className={cn("size-3.5", isFavorite(candidate.id) && "fill-current")} />
        </button>
      </div>
    );
  };

  return (
    <Dropdown open={open} onOpenChange={setOpen}>
      <DropdownTrigger asChild>
        <button
          type="button"
          aria-label="Switch project"
          className={cn(
            "flex w-full items-center gap-2.5 rounded-md border border-border bg-surface-2 text-left transition",
            "hover:border-border-strong hover:bg-surface-3",
            "data-[state=open]:border-border-strong data-[state=open]:bg-surface-3",
            collapsed ? "size-9 justify-center p-0" : "px-2.5 py-2"
          )}
        >
          {project ? (
            <Avatar name={project.name} size={collapsed ? "sm" : "md"} square />
          ) : (
            <span className="grid size-8 place-items-center rounded-md border border-dashed border-border-strong text-subtle-foreground">
              <Plus className="size-4" />
            </span>
          )}
          {!collapsed ? (
            <>
              <span className="min-w-0 flex-1">
                <span className="block text-2xs uppercase tracking-wider text-subtle-foreground">Project</span>
                <span className="block truncate text-sm font-medium">
                  {project?.name ?? "No project yet"}
                </span>
              </span>
              <ChevronsUpDown className="size-3.5 shrink-0 text-subtle-foreground" aria-hidden />
            </>
          ) : null}
        </button>
      </DropdownTrigger>

      <DropdownContent align="start" className="w-72 p-0" sideOffset={8}>
        <div className="relative border-b border-border p-2">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-3.5 -translate-y-1/2 text-subtle-foreground" aria-hidden />
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find a project…"
            aria-label="Find a project"
            className="h-8 w-full rounded-md bg-surface-2 pl-8 pr-2 text-sm outline-none placeholder:text-subtle-foreground focus:ring-1 focus:ring-primary/30"
          />
        </div>

        <div className="max-h-80 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <p className="px-2.5 py-6 text-center text-xs text-muted-foreground">
              {projects.length === 0 ? "No projects in this organization yet." : "No project matches that search."}
            </p>
          ) : (
            <>
              {favoriteProjects.length > 0 ? (
                <>
                  <DropdownLabel className="flex items-center gap-1.5">
                    <Star className="size-3" aria-hidden /> Favorites
                  </DropdownLabel>
                  {favoriteProjects.map(renderRow)}
                </>
              ) : null}

              {recentProjects.length > 0 ? (
                <>
                  {favoriteProjects.length > 0 ? <DropdownSeparator /> : null}
                  <DropdownLabel className="flex items-center gap-1.5">
                    <Clock className="size-3" aria-hidden /> Recent
                  </DropdownLabel>
                  {recentProjects.map(renderRow)}
                </>
              ) : null}

              {otherProjects.length > 0 ? (
                <>
                  {favoriteProjects.length > 0 || recentProjects.length > 0 ? <DropdownSeparator /> : null}
                  <DropdownLabel>All projects</DropdownLabel>
                  {otherProjects.map(renderRow)}
                </>
              ) : null}
            </>
          )}
        </div>

        <DropdownSeparator className="my-0" />
        <a
          href="/projects"
          className="flex items-center gap-2.5 px-3 py-2.5 text-sm text-muted-foreground transition hover:bg-surface-3 hover:text-foreground"
        >
          <Plus className="size-4" aria-hidden />
          New project
        </a>
      </DropdownContent>
    </Dropdown>
  );
}
