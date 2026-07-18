import { NextResponse } from "next/server";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api/v1";

export async function POST(request: Request) {
  const token = process.env.QAUTOAI_API_TOKEN;
  const organizationId = process.env.QAUTOAI_ORGANIZATION_ID;
  const projectId = process.env.QAUTOAI_PROJECT_ID;

  if (!token || !organizationId || !projectId) {
    return NextResponse.json(
      {
        detail:
          "Scanner requires QAUTOAI_API_TOKEN, QAUTOAI_ORGANIZATION_ID, and QAUTOAI_PROJECT_ID on the Next.js server."
      },
      { status: 503 }
    );
  }

  const body = await request.json();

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
