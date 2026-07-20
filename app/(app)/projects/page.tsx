"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import {
  Boxes,
  Check,
  ExternalLink,
  MoreHorizontal,
  Plus,
  Star,
  Trash2,
  TriangleAlert
} from "lucide-react";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { invalidate, useMutation, useQuery } from "@/hooks/use-query";
import { useDataTable } from "@/hooks/use-data-table";
import { useFavoriteProjects } from "@/hooks/use-project-prefs";
import { createProject, deleteProject, getDashboardMetrics, keys } from "@/lib/api/endpoints";
import { errorMessage } from "@/lib/api/client";
import type { DashboardMetrics, Project } from "@/lib/api/types";
import { DataState, isBlocked } from "@/components/data-state";
import { PageHeading } from "@/components/page-heading";
import { EmptyState, ErrorBanner } from "@/components/empty-state";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@/components/ui/dialog";
import {
  Dropdown,
  DropdownContent,
  DropdownItem,
  DropdownSeparator,
  DropdownTrigger
} from "@/components/ui/dropdown";
import { Field, Input, Textarea } from "@/components/ui/input";
import { SkeletonList } from "@/components/ui/skeleton";
import { Toolbar } from "@/components/ui/toolbar";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { formatDate, formatNumber, formatRelativeTime } from "@/lib/format";

/**
 * Project management.
 *
 * Create and delete are the only mutations the API supports — there is no
 * PUT/PATCH for projects, so name, URL and description are read-only after
 * creation and no edit affordance is offered.
 */
export default function ProjectsPage() {
  const { authenticated, projects, project, selectProject, isLoading, error, refetchProjects, canAdmin, canWrite } =
    useWorkspace();
  const toast = useToast();
  const { isFavorite, toggleFavorite } = useFavoriteProjects();

  const [createOpen, setCreateOpen] = React.useState(false);
  const [pendingDelete, setPendingDelete] = React.useState<Project | null>(null);

  const table = useDataTable<Project, "name" | "created_at">({
    rows: projects,
    getRowId: (row) => row.id,
    searchFields: (row) => [row.name, row.base_url, row.description],
    sortAccessors: {
      name: (row) => row.name,
      created_at: (row) => new Date(row.created_at).getTime()
    },
    initialSort: { key: "created_at", direction: "desc" },
    pageSize: 24
  });

  const blockedProps = {
    authenticated,
    error,
    onRetry: refetchProjects,
    entity: "projects"
  };
  const blocked = isBlocked(blockedProps);

  if (blocked && !isLoading) {
    return (
      <>
        <PageHeading eyebrow="Workspace" title="Projects" description="Every project in this organization." />
        <DataState {...blockedProps} />
      </>
    );
  }

  return (
    <>
      <PageHeading
        eyebrow="Workspace"
        title="Projects"
        description="Projects scope test cases, executions, scans and reports. Switch between them from here or with the project picker."
        meta={
          <span className="text-2xs text-subtle-foreground">
            {formatNumber(projects.length)} {projects.length === 1 ? "project" : "projects"}
          </span>
        }
        action={
          canWrite ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus />
              New project
            </Button>
          ) : null
        }
      />

      {isLoading ? (
        <SkeletonList rows={4} />
      ) : projects.length === 0 ? (
        <EmptyState
          kind="empty"
          icon={Boxes}
          title="No projects yet"
          description="A project is the container for everything QAutoAI records — generated tests, executions, scans and release reports. Create one to get started."
          action={
            canWrite ? (
              <Button onClick={() => setCreateOpen(true)}>
                <Plus />
                Create your first project
              </Button>
            ) : (
              <span className="text-xs text-muted-foreground">
                Your role cannot create projects. Ask an admin or manager.
              </span>
            )
          }
        />
      ) : (
        <div className="space-y-4">
          <Toolbar
            search={table.search}
            onSearchChange={table.setSearch}
            searchPlaceholder="Search projects…"
            onReset={table.resetFilters}
            hasActiveFilters={table.hasActiveFilters}
          />

          {table.rows.length === 0 ? (
            <EmptyState
              kind="search"
              title="No projects match that search"
              description="Try a different name or base URL."
              action={
                <Button variant="secondary" size="sm" onClick={table.resetFilters}>
                  Clear search
                </Button>
              }
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {table.rows.map((candidate) => (
                <ProjectCard
                  key={candidate.id}
                  project={candidate}
                  active={candidate.id === project?.id}
                  favorite={isFavorite(candidate.id)}
                  canDelete={canAdmin}
                  onSelect={() => {
                    selectProject(candidate.id);
                    toast.success(`Switched to ${candidate.name}`);
                  }}
                  onToggleFavorite={() => toggleFavorite(candidate.id)}
                  onDelete={() => setPendingDelete(candidate)}
                />
              ))}
            </div>
          )}
        </div>
      )}

      <CreateProjectDialog open={createOpen} onOpenChange={setCreateOpen} />
      <DeleteProjectDialog project={pendingDelete} onClose={() => setPendingDelete(null)} />
    </>
  );
}

function ProjectCard({
  project,
  active,
  favorite,
  canDelete,
  onSelect,
  onToggleFavorite,
  onDelete
}: {
  project: Project;
  active: boolean;
  favorite: boolean;
  canDelete: boolean;
  onSelect: () => void;
  onToggleFavorite: () => void;
  onDelete: () => void;
}) {
  // Per-project metrics are only fetched for the active project — one request
  // per card would mean N requests just to render the grid.
  const metrics = useQuery<DashboardMetrics>(
    active ? keys.dashboard(project.id) : null,
    () => getDashboardMetrics(project.id),
    { enabled: active }
  );

  return (
    <Card
      className={cn(
        "group relative flex flex-col p-4 transition-shadow hover:shadow-md",
        active && "ring-1 ring-primary/40"
      )}
    >
      <div className="flex items-start gap-3">
        <Avatar name={project.name} size="lg" square />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <h3 className="min-w-0 truncate text-sm font-semibold">{project.name}</h3>
            {active ? (
              <Badge tone="primary" size="sm">
                Active
              </Badge>
            ) : null}
          </div>
          {project.base_url ? (
            <a
              href={project.base_url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(event) => event.stopPropagation()}
              className="mt-0.5 inline-flex items-center gap-1 truncate text-2xs text-muted-foreground transition hover:text-primary"
            >
              <span className="truncate">{project.base_url}</span>
              <ExternalLink className="size-2.5 shrink-0" aria-hidden />
            </a>
          ) : (
            <p className="mt-0.5 text-2xs text-subtle-foreground">No base URL</p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={onToggleFavorite}
            aria-label={favorite ? `Unfavorite ${project.name}` : `Favorite ${project.name}`}
            className={cn(
              "grid size-7 place-items-center rounded-md transition",
              favorite
                ? "text-warning"
                : "text-subtle-foreground opacity-0 hover:bg-surface-3 hover:text-foreground group-hover:opacity-100"
            )}
          >
            <Star className={cn("size-3.5", favorite && "fill-current")} />
          </button>

          <Dropdown>
            <DropdownTrigger asChild>
              <Button variant="ghost" size="icon-xs" aria-label={`Actions for ${project.name}`}>
                <MoreHorizontal />
              </Button>
            </DropdownTrigger>
            <DropdownContent align="end">
              <DropdownItem onSelect={onSelect} disabled={active}>
                <Check />
                {active ? "Current project" : "Switch to project"}
              </DropdownItem>
              <DropdownItem asChild>
                <Link href={"/dashboard" as Route}>
                  <Boxes />
                  Open dashboard
                </Link>
              </DropdownItem>
              {canDelete ? (
                <>
                  <DropdownSeparator />
                  <DropdownItem destructive onSelect={onDelete}>
                    <Trash2 />
                    Delete project
                  </DropdownItem>
                </>
              ) : null}
            </DropdownContent>
          </Dropdown>
        </div>
      </div>

      {project.description ? (
        <p className="mt-3 line-clamp-2 text-xs leading-5 text-muted-foreground">{project.description}</p>
      ) : null}

      {/* Only the active project has metrics loaded. */}
      {active && metrics.data ? (
        <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border pt-3">
          <CardStat label="Tests" value={formatNumber(metrics.data.total_test_cases)} />
          <CardStat label="Runs" value={formatNumber(metrics.data.total_executions)} />
          <CardStat
            label="Open bugs"
            value={formatNumber(metrics.data.open_bug_reports)}
            tone={metrics.data.open_bug_reports > 0 ? "text-danger" : undefined}
          />
        </div>
      ) : null}

      <div className="mt-auto flex items-center justify-between gap-2 pt-3">
        <span className="text-2xs text-subtle-foreground" title={formatDate(project.created_at)}>
          Created {formatRelativeTime(project.created_at)}
        </span>
        {!active ? (
          <Button variant="secondary" size="xs" onClick={onSelect}>
            Switch
          </Button>
        ) : null}
      </div>
    </Card>
  );
}

function CardStat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div>
      <p className={cn("text-sm font-semibold tabular", tone)}>{value}</p>
      <p className="text-2xs text-subtle-foreground">{label}</p>
    </div>
  );
}

function CreateProjectDialog({
  open,
  onOpenChange
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { selectProject } = useWorkspace();
  const toast = useToast();

  const [name, setName] = React.useState("");
  const [baseUrl, setBaseUrl] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [urlError, setUrlError] = React.useState<string | null>(null);

  const create = useMutation(createProject);

  React.useEffect(() => {
    if (open) {
      setName("");
      setBaseUrl("");
      setDescription("");
      setUrlError(null);
      create.reset();
    }
    // `create` is stable enough for this reset-on-open; adding it loops.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setUrlError(null);

    const trimmedUrl = baseUrl.trim();
    if (trimmedUrl) {
      try {
        new URL(trimmedUrl);
      } catch {
        setUrlError("Enter a full URL including the protocol, e.g. https://example.com");
        return;
      }
    }

    const result = await create.mutate({
      name: name.trim(),
      base_url: trimmedUrl || null,
      description: description.trim() || null
    });
    if (!result) return;

    invalidate(keys.projects());
    selectProject(result.id);
    onOpenChange(false);
    toast.success(`${result.name} created`, "It is now your active project.");
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={onSubmit}>
          <DialogHeader>
            <DialogTitle>New project</DialogTitle>
            <DialogDescription>
              Projects scope every test case, execution, scan and report.
            </DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-4">
            <Field label="Project name" htmlFor="project-name" required>
              <Input
                id="project-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Checkout service"
                maxLength={255}
                autoFocus
                required
              />
            </Field>

            <Field
              label="Base URL"
              htmlFor="project-url"
              hint="Used as the default target for website scans."
              error={urlError}
            >
              <Input
                id="project-url"
                value={baseUrl}
                onChange={(event) => setBaseUrl(event.target.value)}
                placeholder="https://app.example.com"
                inputMode="url"
                aria-invalid={Boolean(urlError)}
              />
            </Field>

            <Field label="Description" htmlFor="project-description">
              <Textarea
                id="project-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="What this project covers"
                className="min-h-20"
              />
            </Field>

            {create.error ? (
              <ErrorBanner title="Could not create project" description={errorMessage(create.error)} />
            ) : null}
          </DialogBody>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={create.isPending} disabled={!name.trim()}>
              <Plus />
              Create project
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteProjectDialog({ project, onClose }: { project: Project | null; onClose: () => void }) {
  const toast = useToast();
  const [confirmation, setConfirmation] = React.useState("");
  const remove = useMutation(deleteProject);

  const resetMutation = remove.reset;
  React.useEffect(() => {
    setConfirmation("");
    // Clear any error from a previous attempt, so reopening the dialog does not
    // show a stale failure banner.
    resetMutation();
  }, [project, resetMutation]);

  async function onConfirm() {
    if (!project) return;
    const result = await remove.mutate(project.id);
    // `mutate` resolves to null on failure. Reading `remove.error` here would be
    // stale — the state update from this same call has not been applied yet.
    if (!result) return;

    invalidate(keys.projects());
    onClose();
    toast.success(`${project.name} deleted`);
  }

  const matches = confirmation.trim() === project?.name;

  return (
    <Dialog open={Boolean(project)} onOpenChange={(open) => !open && onClose()}>
      {project ? (
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <TriangleAlert className="size-4 text-danger" aria-hidden />
              Delete project
            </DialogTitle>
            <DialogDescription>This cannot be undone.</DialogDescription>
          </DialogHeader>

          <DialogBody className="space-y-4">
            <p className="text-sm leading-6 text-muted-foreground">
              Deleting <span className="font-medium text-foreground">{project.name}</span> removes its
              test cases, executions, scans, bug reports and release reports.
            </p>

            <Field label={`Type "${project.name}" to confirm`} htmlFor="confirm-delete">
              <Input
                id="confirm-delete"
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                autoComplete="off"
                placeholder={project.name}
              />
            </Field>

            {remove.error ? (
              <ErrorBanner title="Could not delete project" description={errorMessage(remove.error)} />
            ) : null}
          </DialogBody>

          <DialogFooter>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="danger" onClick={onConfirm} loading={remove.isPending} disabled={!matches}>
              <Trash2 />
              Delete permanently
            </Button>
          </DialogFooter>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
