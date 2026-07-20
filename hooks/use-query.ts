"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api/client";

/**
 * A minimal stale-while-revalidate cache.
 *
 * Deliberately not a dependency: the app needs cache + in-flight dedupe +
 * targeted invalidation and nothing else, and owning it keeps mutation
 * invalidation explicit at the call site.
 */

type CacheEntry = {
  data: unknown;
  error: ApiError | null;
  updatedAt: number;
};

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<unknown>>();
const subscribers = new Map<string, Set<() => void>>();

function notify(key: string) {
  subscribers.get(key)?.forEach((listener) => listener());
}

function subscribe(key: string, listener: () => void) {
  const listeners = subscribers.get(key) ?? new Set();
  listeners.add(listener);
  subscribers.set(key, listeners);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) subscribers.delete(key);
  };
}

/**
 * Drops cached data for `prefix` and any key nested beneath it, then wakes
 * subscribers so mounted queries refetch.
 *
 * Matching is on a path boundary, not a bare `startsWith`: `keys.projects()` is
 * the string `"projects"`, and a prefix match would also wipe every
 * `projects/{id}/…` entry — including the one `WorkspaceProvider` depends on,
 * which would blank the whole app after creating a project.
 */
export function invalidate(prefix: string) {
  for (const key of Array.from(cache.keys())) {
    if (key === prefix || key.startsWith(`${prefix}/`)) {
      cache.delete(key);
      notify(key);
    }
  }
}

/** Replaces a cached value without a network round trip (optimistic updates). */
export function mutateCache<T>(key: string, updater: T | ((current: T | undefined) => T)) {
  const current = cache.get(key)?.data as T | undefined;
  const next = typeof updater === "function" ? (updater as (c: T | undefined) => T)(current) : updater;
  cache.set(key, { data: next, error: null, updatedAt: Date.now() });
  notify(key);
}

export function clearCache() {
  cache.clear();
  inflight.clear();
  subscribers.forEach((_, key) => notify(key));
}

/** How long a cached value is served before a background refetch is kicked off. */
const DEFAULT_STALE_MS = 30_000;

export type QueryState<T> = {
  data: T | undefined;
  error: ApiError | null;
  /** True only on the first load, when there is nothing to show yet. */
  isLoading: boolean;
  /** True while refetching with data already on screen. */
  isValidating: boolean;
  updatedAt: number | null;
  refetch: () => Promise<void>;
};

export type QueryOptions = {
  /** Skips the request entirely — use while a prerequisite (project id) is unknown. */
  enabled?: boolean;
  staleTime?: number;
  /** Poll interval in ms. Paused automatically while the tab is hidden. */
  refetchInterval?: number;
};

export function useQuery<T>(
  key: string | null,
  fetcher: () => Promise<T>,
  options: QueryOptions = {}
): QueryState<T> {
  const { enabled = true, staleTime = DEFAULT_STALE_MS, refetchInterval } = options;
  const active = Boolean(key) && enabled;

  const [, forceRender] = useState(0);
  const rerender = useCallback(() => forceRender((n) => n + 1), []);

  // Keep the latest fetcher without making it a dependency — screens routinely
  // pass an inline closure, which would otherwise refetch on every render.
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const [isValidating, setIsValidating] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const run = useCallback(
    async (force: boolean) => {
      if (!key || !active) return;

      const entry = cache.get(key);
      const fresh = entry && Date.now() - entry.updatedAt < staleTime;
      if (!force && fresh && !entry.error) return;

      const existing = inflight.get(key);
      if (existing) {
        await existing.catch(() => undefined);
        return;
      }

      if (mountedRef.current) setIsValidating(true);

      const promise = fetcherRef
        .current()
        .then((data) => {
          cache.set(key, { data, error: null, updatedAt: Date.now() });
          return data as unknown;
        })
        .catch((error: unknown) => {
          // An aborted request is not a failure state — leave the cache alone.
          if (error instanceof DOMException && error.name === "AbortError") throw error;
          const apiError =
            error instanceof ApiError
              ? error
              : new ApiError(error instanceof Error ? error.message : "Request failed.", 500);
          cache.set(key, {
            data: cache.get(key)?.data,
            error: apiError,
            updatedAt: Date.now()
          });
          throw apiError;
        })
        .finally(() => {
          inflight.delete(key);
          notify(key);
        });

      inflight.set(key, promise);
      await promise.catch(() => undefined);
      if (mountedRef.current) setIsValidating(false);
    },
    [key, active, staleTime]
  );

  useEffect(() => {
    if (!key || !active) return;
    return subscribe(key, () => {
      rerender();
      // `invalidate` deletes the entry; without this the query would re-render
      // with no data and sit at isLoading forever, because the effect below only
      // re-runs when key/active/staleTime change.
      //
      // Guarded on absence rather than staleness: an entry that failed is left
      // in place with its error, and refetching on that notification would spin
      // a failing endpoint in a tight loop.
      if (!cache.has(key)) void run(false);
    });
  }, [key, active, rerender, run]);

  useEffect(() => {
    void run(false);
  }, [run]);

  useEffect(() => {
    if (!refetchInterval || !active) return;
    const timer = window.setInterval(() => {
      // Polling a hidden tab burns quota for output nobody is looking at.
      if (document.visibilityState === "visible") void run(true);
    }, refetchInterval);
    return () => window.clearInterval(timer);
  }, [refetchInterval, active, run]);

  const entry = key ? cache.get(key) : undefined;

  return {
    data: entry?.data as T | undefined,
    error: entry?.error ?? null,
    isLoading: active && !entry,
    isValidating,
    updatedAt: entry?.updatedAt ?? null,
    refetch: useCallback(() => run(true), [run])
  };
}

/**
 * Companion to `useQuery` for writes: tracks pending/error state and leaves
 * cache invalidation to the caller.
 */
export function useMutation<TArgs extends unknown[], TResult>(
  action: (...args: TArgs) => Promise<TResult>
) {
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const actionRef = useRef(action);
  actionRef.current = action;

  const mutate = useCallback(async (...args: TArgs): Promise<TResult | null> => {
    setIsPending(true);
    setError(null);
    try {
      const result = await actionRef.current(...args);
      return result;
    } catch (caught) {
      const apiError =
        caught instanceof ApiError
          ? caught
          : new ApiError(caught instanceof Error ? caught.message : "Request failed.", 500);
      if (mountedRef.current) setError(apiError);
      return null;
    } finally {
      if (mountedRef.current) setIsPending(false);
    }
  }, []);

  return { mutate, isPending, error, reset: useCallback(() => setError(null), []) };
}
