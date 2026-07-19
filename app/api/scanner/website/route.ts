import { NextResponse } from "next/server";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api/v1";

export async function POST(request: Request) {
  const body = await request.json();
  const authorization = request.headers.get("authorization");
  const token = authorization?.replace(/^Bearer\s+/i, "") || process.env.QAUTOAI_API_TOKEN;
  const organizationId = request.headers.get("x-qautoai-organization-id") || process.env.QAUTOAI_ORGANIZATION_ID;
  const projectId = body.projectId || process.env.QAUTOAI_PROJECT_ID;

  if (!token || !organizationId) {
    return NextResponse.json(
      {
        detail: "Log in or sign up before running a website scan."
      },
      { status: 401 }
    );
  }

  if (!projectId) {
    return NextResponse.json(
      {
        detail: "Create or select a project before running a website scan."
      },
      { status: 422 }
    );
  }

  const response = await fetch(`${API_URL}/projects/${projectId}/scanner/website`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      authorization: `Bearer ${token}`,
      "x-qautoai-organization-id": organizationId
    },
    body: JSON.stringify({
      url: body.url,
      max_pages: body.maxPages ?? 50,
      max_depth: body.maxDepth ?? 4
    })
  });

  const payload = await response.json().catch(() => ({ detail: response.statusText }));
  return NextResponse.json(payload, { status: response.status });
}
