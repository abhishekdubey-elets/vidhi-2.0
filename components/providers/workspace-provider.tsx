"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ApiError, clearSession, getSelectedProjectId, getStoredUser, isAuthenticated, persistSelectedProject, type StoredUser } from "@/lib/api/client";
import { keys, listProjects } from "@/lib/api/endpoints";
import type { Project, Role } from "@/lib/api/types";
import { clearCache, useQuery } from "@/hooks/use-query";

/**
 * Owns the session, the project list and the active project.
 *
 * Previously every screen re-fetched `/projects` and re-derived the selection
 * from localStorage. Hoisting it here means one request per session and a
 * single place that defines what "the current project" is.
 */

type WorkspaceContextValue = {
  user: StoredUser | null;
  role: Role | null;
  authenticated: boolean;

  projects: Project[];
  project: Project | null;
  projectId: string | null;
  selectProject: (projectId: string) => void;

  isLoading: boolean;
  error: ApiError | null;
  refetchProjects: () => Promise<void>;

  signOut: () => void;
  /** True when the role is allowed to create/modify resources. */
  canWrite: boolean;
  /** True for admin/manager — the roles gated behind `require_roles`. */
  canAdmin: boolean;
};

const WorkspaceContext = React.createContext<WorkspaceContextValue | null>(null);

export function useWorkspace() {
  const context = React.useContext(WorkspaceContext);
  if (!context) throw new Error("useWorkspace must be used inside <WorkspaceProvider>.");
  return context;
}

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [user, setUser] = React.useState<StoredUser | null>(null);
  const [authenticated, setAuthenticated] = React.useState(false);
  const [ready, setReady] = React.useState(false);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);

  // localStorage is unavailable during SSR, so session hydration waits for mount.
  React.useEffect(() => {
    setUser(getStoredUser());
    setAuthenticated(isAuthenticated());
    setSelectedId(getSelectedProjectId());
    setReady(true);
  }, []);

  const {
    data: projects,
    error,
    isLoading,
    refetch
  } = useQuery<Project[]>(keys.projects(), listProjects, { enabled: ready && authenticated });

  const list = React.useMemo(() => projects ?? [], [projects]);

  // Fall back to the first project when nothing is stored, or when the stored
  // id points at a project that no longer exists.
  const project = React.useMemo(() => {
    if (list.length === 0) return null;
    return list.find((candidate) => candidate.id === selectedId) ?? list[0];
  }, [list, selectedId]);

  React.useEffect(() => {
    if (project && project.id !== selectedId) {
      persistSelectedProject(project.id);
      setSelectedId(project.id);
    }
  }, [project, selectedId]);

  const selectProject = React.useCallback((projectId: string) => {
    persistSelectedProject(projectId);
    setSelectedId(projectId);
  }, []);

  const signOut = React.useCallback(() => {
    clearSession();
    clearCache();
    setUser(null);
    setAuthenticated(false);
    router.push("/login");
  }, [router]);

  const role = (user?.role ?? null) as Role | null;

  const value = React.useMemo<WorkspaceContextValue>(
    () => ({
      user,
      role,
      authenticated,
      projects: list,
      project,
      projectId: project?.id ?? null,
      selectProject,
      // Stay in the loading state until the session has hydrated, otherwise the
      // first paint reports "signed out" for everyone.
      isLoading: !ready || isLoading,
      error,
      refetchProjects: refetch,
      signOut,
      canWrite: role !== null,
      canAdmin: role === "admin" || role === "manager"
    }),
    [user, role, authenticated, list, project, selectProject, ready, isLoading, error, refetch, signOut]
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}
