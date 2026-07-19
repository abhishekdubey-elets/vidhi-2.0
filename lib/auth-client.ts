"use client";

export type AuthUser = {
  id: string;
  email: string;
  name?: string | null;
  avatar_url?: string | null;
  disabled: boolean;
  created_at: string;
};

export type AuthOrganization = {
  id: string;
  name: string;
  slug: string;
  plan: string;
  created_at: string;
};

export type AuthResponse = {
  access_token: string;
  token_type: "bearer";
  expires_at: string;
  user: AuthUser;
  organization: AuthOrganization;
  role: string;
};

export const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api/v1";

export function persistAuthSession(session: AuthResponse) {
  localStorage.setItem("qautoai.accessToken", session.access_token);
  localStorage.setItem("qautoai.organizationId", session.organization.id);
  localStorage.setItem("qautoai.organizationSlug", session.organization.slug);
  localStorage.setItem("qautoai.role", session.role);
  localStorage.setItem(
    "qautoai.user",
    JSON.stringify({
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
      organizationId: session.organization.id,
      organizationName: session.organization.name,
      role: session.role
    })
  );
}

export function getStoredAuthSession() {
  return {
    accessToken: localStorage.getItem("qautoai.accessToken"),
    organizationId: localStorage.getItem("qautoai.organizationId"),
    projectId: localStorage.getItem("qautoai.projectId")
  };
}

export function persistSelectedProject(projectId: string) {
  localStorage.setItem("qautoai.projectId", projectId);
}

export async function readApiError(response: Response) {
  try {
    const body = await response.json();
    if (typeof body.detail === "string") {
      return body.detail;
    }
  } catch {
    return "Request failed. Please try again.";
  }
  return "Request failed. Please try again.";
}
