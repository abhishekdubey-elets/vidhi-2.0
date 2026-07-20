"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * Favourites and recents are the user's own UI preferences, so they live in
 * localStorage — the API has no endpoint for them and inventing one server-side
 * is not this layer's job.
 */

const FAVORITES_KEY = "qautoai.favoriteProjects";
const RECENTS_KEY = "qautoai.recentProjects";
const MAX_RECENTS = 5;

function read(key: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function write(key: string, value: string[]) {
  localStorage.setItem(key, JSON.stringify(value));
  window.dispatchEvent(new CustomEvent(`qautoai:${key}`));
}

export function useFavoriteProjects() {
  const [favorites, setFavorites] = useState<string[]>([]);

  useEffect(() => {
    setFavorites(read(FAVORITES_KEY));
    const sync = () => setFavorites(read(FAVORITES_KEY));
    window.addEventListener(`qautoai:${FAVORITES_KEY}`, sync);
    // Keep tabs in sync when the same account is open twice.
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(`qautoai:${FAVORITES_KEY}`, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const toggleFavorite = useCallback((projectId: string) => {
    const current = read(FAVORITES_KEY);
    const next = current.includes(projectId)
      ? current.filter((id) => id !== projectId)
      : [...current, projectId];
    write(FAVORITES_KEY, next);
    setFavorites(next);
  }, []);

  const isFavorite = useCallback((projectId: string) => favorites.includes(projectId), [favorites]);

  return { favorites, toggleFavorite, isFavorite };
}

export function useRecentProjects(activeProjectId: string | null) {
  const [recents, setRecents] = useState<string[]>([]);

  useEffect(() => {
    setRecents(read(RECENTS_KEY));
  }, []);

  // Promote the active project to the front of the list whenever it changes.
  useEffect(() => {
    if (!activeProjectId) return;
    const current = read(RECENTS_KEY);
    if (current[0] === activeProjectId) return;
    const next = [activeProjectId, ...current.filter((id) => id !== activeProjectId)].slice(0, MAX_RECENTS);
    write(RECENTS_KEY, next);
    setRecents(next);
  }, [activeProjectId]);

  return recents;
}
