"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { Boxes, LogIn, RefreshCw } from "lucide-react";
import type { ApiError } from "@/lib/api/client";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";

export type DataStateProps = {
  authenticated: boolean;
  /** `undefined` for screens that are not project-scoped, or while loading. */
  projectId?: string | null;
  error?: ApiError | null;
  isEmpty?: boolean;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  emptyIcon?: React.ElementType;
  entity?: string;
};

/**
 * True when `DataState` would render something instead of `null`.
 *
 * Pages must branch on this, never on the element itself: `<DataState … />` is
 * a plain object and therefore always truthy, so `if (element && …)` silently
 * reduces to `if (…)` and blanks the page body.
 */
export function isBlocked({ authenticated, projectId, error, isEmpty }: DataStateProps) {
  return !authenticated || projectId === null || Boolean(error) || Boolean(isEmpty);
}

/**
 * Resolves the four non-success outcomes every data screen shares — signed
 * out, no project, request failed, nothing returned — so each page states them
 * identically instead of inventing its own wording.
 *
 * Returns `null` when there is data to render.
 */
export function DataState({
  authenticated,
  projectId,
  error,
  isEmpty,
  onRetry,
  emptyTitle,
  emptyDescription,
  emptyAction,
  emptyIcon,
  entity = "data"
}: DataStateProps) {
  if (!authenticated) {
    return (
      <EmptyState
        kind="auth"
        title="Sign in to continue"
        description="This workspace requires an authenticated session before any project data can be loaded."
        action={
          <Link
            href={"/login" as Route}
            className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-3.5 text-sm font-medium text-primary-foreground transition hover:bg-primary/90"
          >
            <LogIn className="size-4" />
            Sign in
          </Link>
        }
        secondaryAction={
          <Link
            href={"/signup" as Route}
            className="text-sm text-muted-foreground transition hover:text-foreground"
          >
            Create an account
          </Link>
        }
      />
    );
  }

  if (projectId === null) {
    return (
      <EmptyState
        kind="empty"
        icon={Boxes}
        title="No project yet"
        description="Projects scope every test case, execution and report. Create one to start working."
        action={
          <Link
            href={"/projects" as Route}
            className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-3.5 text-sm font-medium text-primary-foreground transition hover:bg-primary/90"
          >
            <Boxes className="size-4" />
            Create a project
          </Link>
        }
      />
    );
  }

  if (error) {
    // A 401/403 here means the stored token is stale, not that the user never signed in.
    if (error.isAuth) {
      return (
        <EmptyState
          kind="auth"
          title="Session expired"
          description={`${error.message} Sign in again to restore access to this workspace.`}
          action={
            <Link
              href={"/login" as Route}
              className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-3.5 text-sm font-medium text-primary-foreground transition hover:bg-primary/90"
            >
              <LogIn className="size-4" />
              Sign in again
            </Link>
          }
        />
      );
    }

    return (
      <EmptyState
        kind={error.isOffline ? "offline" : "error"}
        title={error.isOffline ? "Cannot reach the API" : `Could not load ${entity}`}
        description={error.message}
        action={
          onRetry ? (
            <Button variant="secondary" onClick={onRetry}>
              <RefreshCw />
              Try again
            </Button>
          ) : undefined
        }
        hint={
          error.isOffline ? (
            <span className="font-mono text-2xs">
              Check the FastAPI service and NEXT_PUBLIC_API_URL
            </span>
          ) : undefined
        }
      />
    );
  }

  if (isEmpty) {
    return (
      <EmptyState
        kind="empty"
        icon={emptyIcon}
        title={emptyTitle ?? `No ${entity} yet`}
        description={
          emptyDescription ??
          `Nothing has been recorded for this project. New ${entity} will appear here automatically.`
        }
        action={emptyAction}
      />
    );
  }

  return null;
}
