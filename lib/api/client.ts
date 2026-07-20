"use client";

import type { AuthResponse } from "./types";

export const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api/v1";

const STORAGE_KEYS = {
  accessToken: "qautoai.accessToken",
  organizationId: "qautoai.organizationId",
  organizationSlug: "qautoai.organizationSlug",
  role: "qautoai.role",
  user: "qautoai.user",
  projectId: "qautoai.projectId"
} as const;

export type StoredUser = {
  id: string;
  email: string;
  name?: string | null;
  organizationId: string;
  organizationName: string;
  organizationSlug?: string;
  organizationPlan?: string;
  role: string;
};

/**
 * A failed API call. `status` is `"network"` when the request never reached the
 * backend, which the UI renders differently from a 4xx/5xx.
 */
export class ApiError extends Error {
  readonly status: number | "network";

  constructor(message: string, status: number | "network") {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }

  get isAuth() {
    return this.status === 401 || this.status === 403;
  }

  get isOffline() {
    return this.status === "network";
  }

  /** 503 is what the backend returns when a provider key is not configured. */
  get isUnconfigured() {
    return this.status === 503;
  }
}

/* -- Session -------------------------------------------------------------- */

export function getSession() {
  if (typeof window === "undefined") {
    return { accessToken: null, organizationId: null, projectId: null, role: null };
  }
  return {
    accessToken: localStorage.getItem(STORAGE_KEYS.accessToken),
    organizationId: localStorage.getItem(STORAGE_KEYS.organizationId),
    projectId: localStorage.getItem(STORAGE_KEYS.projectId),
    role: localStorage.getItem(STORAGE_KEYS.role)
  };
}

export function getStoredUser(): StoredUser | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(STORAGE_KEYS.user);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredUser;
  } catch {
    localStorage.removeItem(STORAGE_KEYS.user);
    return null;
  }
}

export function persistSession(session: AuthResponse) {
  localStorage.setItem(STORAGE_KEYS.accessToken, session.access_token);
  localStorage.setItem(STORAGE_KEYS.organizationId, session.organization.id);
  localStorage.setItem(STORAGE_KEYS.organizationSlug, session.organization.slug);
  localStorage.setItem(STORAGE_KEYS.role, session.role);
  localStorage.setItem(
    STORAGE_KEYS.user,
    JSON.stringify({
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
      organizationId: session.organization.id,
      organizationName: session.organization.name,
      organizationSlug: session.organization.slug,
      organizationPlan: session.organization.plan,
      role: session.role
    } satisfies StoredUser)
  );
}

export function persistSelectedProject(projectId: string) {
  localStorage.setItem(STORAGE_KEYS.projectId, projectId);
  window.dispatchEvent(new CustomEvent("qautoai:project-changed", { detail: projectId }));
}

export function getSelectedProjectId() {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(STORAGE_KEYS.projectId);
}

export function clearSession() {
  Object.values(STORAGE_KEYS).forEach((key) => localStorage.removeItem(key));
}

export function isAuthenticated() {
  const { accessToken, organizationId } = getSession();
  return Boolean(accessToken && organizationId);
}

/* -- Requests ------------------------------------------------------------- */

function authHeaders(): Record<string, string> {
  const { accessToken, organizationId } = getSession();
  if (!accessToken || !organizationId) {
    throw new ApiError("Sign in to continue.", 401);
  }
  return {
    accept: "application/json",
    authorization: `Bearer ${accessToken}`,
    "x-qautoai-organization-id": organizationId
  };
}

async function readError(response: Response) {
  try {
    const body = (await response.json()) as { detail?: unknown };
    if (typeof body.detail === "string") return body.detail;
    // FastAPI validation errors arrive as a list of {loc, msg, type}.
    if (Array.isArray(body.detail)) {
      const first = body.detail[0] as { msg?: string } | undefined;
      if (first?.msg) return first.msg;
    }
  } catch {
    // Non-JSON error body — fall through to the status text.
  }
  return response.statusText || "Request failed.";
}

type RequestOptions = {
  method?: "GET" | "POST" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
};

/** Authenticated JSON request. Throws `ApiError` on any non-2xx result. */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, signal } = options;

  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}${path}`, {
      method,
      headers: body ? { ...authHeaders(), "content-type": "application/json" } : authHeaders(),
      body: body ? JSON.stringify(body) : undefined,
      signal,
      cache: "no-store"
    });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(
      "Cannot reach the QAutoAI API. Confirm the backend is running and NEXT_PUBLIC_API_URL is correct.",
      "network"
    );
  }

  if (!response.ok) {
    throw new ApiError(await readError(response), response.status);
  }

  if (response.status === 204) return undefined as T;

  // Read as text first: a DELETE that answers 200 with an empty body would make
  // response.json() throw a SyntaxError, surfacing "Unexpected end of JSON
  // input" on an otherwise successful request.
  const payload = await response.text();
  if (!payload) return undefined as T;
  return JSON.parse(payload) as T;
}

/** Unauthenticated request, for signup and login only. */
export async function publicRequest<T>(path: string, body: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body)
    });
  } catch {
    throw new ApiError(
      "Cannot reach the QAutoAI API. Confirm the backend is running and NEXT_PUBLIC_API_URL is correct.",
      "network"
    );
  }

  if (!response.ok) {
    throw new ApiError(await readError(response), response.status);
  }
  return (await response.json()) as T;
}

/** Normalises anything thrown inside a handler into a displayable message. */
export function errorMessage(error: unknown, fallback = "Something went wrong.") {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return fallback;
}
