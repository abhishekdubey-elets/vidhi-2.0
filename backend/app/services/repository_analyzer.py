from __future__ import annotations

import re
from collections.abc import Iterable
from typing import Any

CODE_EXTENSIONS = {".py", ".js", ".jsx", ".ts", ".tsx", ".go", ".java", ".rb", ".php"}
HTTP_METHODS = {"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"}
HTTP_PATTERN = re.compile(
    r"(?:@(?:app|router)|(?:app|router))\s*\.\s*(get|post|put|patch|delete|options|head)\s*\(\s*[\"']([^\"']+)",
    re.IGNORECASE,
)
NEXT_HANDLER_PATTERN = re.compile(r"export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\b")
CLIENT_ROUTE_PATTERN = re.compile(
    r"(?:<Route\b[^>]*\bpath\s*=\s*[{]?\s*[\"']([^\"']+)[\"']|\bpath\s*:\s*[\"']([^\"']+)[\"'])",
    re.IGNORECASE,
)


def extension(path: str) -> str:
    dot = path.rfind(".")
    return path[dot:].lower() if dot >= 0 else ""


def is_test_path(path: str) -> bool:
    lower = path.lower()
    filename = lower.rsplit("/", 1)[-1]
    return (
        "/tests/" in lower
        or "/test/" in lower
        or "/__tests__/" in lower
        or "/cypress/" in lower
        or "/e2e/" in lower
        or "/spec/" in lower
        or ".spec." in filename
        or ".test." in filename
    )


def path_to_route(path: str) -> str | None:
    normalized = path.strip("/")
    parts = normalized.split("/")
    if len(parts) < 2:
        return None
    if parts[0] == "src" and len(parts) > 2 and parts[1] in {"app", "pages"}:
        parts = parts[1:]
    if parts[0] == "app" and parts[-1].split(".", 1)[0] == "page":
        route_parts = parts[1:-1]
    elif parts[0] == "pages" and parts[-1].split(".", 1)[0] not in {"_app", "_document", "404", "500"}:
        route_parts = parts[1:]
        route_parts[-1] = route_parts[-1].split(".", 1)[0]
        if route_parts[-1] == "index":
            route_parts.pop()
    else:
        return None
    clean_parts = []
    for part in route_parts:
        if part.startswith("(") and part.endswith(")"):
            continue
        if part.startswith("@"):
            continue
        if part.startswith("[[...") and part.endswith("]]" ):
            clean_parts.append(f":{part[5:-2]}*")
        elif part.startswith("[...") and part.endswith("]"):
            clean_parts.append(f":{part[4:-1]}*")
        elif part.startswith("[") and part.endswith("]"):
            clean_parts.append(f":{part[1:-1]}")
        else:
            clean_parts.append(part)
    return "/" + "/".join(clean_parts) if clean_parts else "/"


def api_route_from_path(path: str) -> str | None:
    normalized = path.strip("/")
    parts = normalized.split("/")
    if parts[:2] == ["src", "app"]:
        parts = parts[1:]
    if len(parts) >= 3 and parts[0] == "app" and parts[1] == "api" and parts[-1].split(".", 1)[0] == "route":
        return "/" + "/".join(parts[2:-1])
    if len(parts) >= 2 and parts[0] == "pages" and parts[1] == "api":
        rest = parts[2:]
        if rest:
            rest[-1] = rest[-1].split(".", 1)[0]
        return "/" + "/".join(rest)
    return None


def test_frameworks(paths: list[str], contents: dict[str, str]) -> list[str]:
    lowered = [path.lower() for path in paths]
    joined_contents = "\n".join(contents.values()).lower()
    frameworks = []
    if any("playwright" in path for path in lowered) or "@playwright/test" in joined_contents:
        frameworks.append("playwright")
    if any("cypress" in path for path in lowered) or "cy.visit(" in joined_contents:
        frameworks.append("cypress")
    if "selenium" in joined_contents:
        frameworks.append("selenium")
    if "pytest" in joined_contents or any(path.endswith(".py") and is_test_path(path) for path in lowered):
        frameworks.append("pytest")
    if "@jest" in joined_contents or "jest" in joined_contents:
        frameworks.append("jest")
    return frameworks


def compact_commit(commit: dict[str, Any]) -> dict[str, str | None]:
    nested = commit.get("commit") if isinstance(commit.get("commit"), dict) else {}
    author = nested.get("author") if isinstance(nested.get("author"), dict) else {}
    return {
        "sha": str(commit.get("sha") or "")[:12],
        "message": str(nested.get("message") or "").split("\n", 1)[0][:300],
        "date": str(author.get("date")) if author.get("date") else None,
    }


def compact_pull_request(pull_request: dict[str, Any]) -> dict[str, str | int | None]:
    return {
        "number": int(pull_request["number"]) if isinstance(pull_request.get("number"), int) else None,
        "title": str(pull_request.get("title") or "")[:300],
        "url": str(pull_request.get("html_url")) if pull_request.get("html_url") else None,
        "updated_at": str(pull_request.get("updated_at")) if pull_request.get("updated_at") else None,
    }


def analyze_repository(
    *,
    repository_id: str,
    repository_url: str,
    full_name: str,
    branch: str,
    paths: Iterable[str],
    contents: dict[str, str],
    tree_truncated: bool,
    commits: list[dict[str, Any]],
    pull_requests: list[dict[str, Any]],
) -> dict[str, Any]:
    files = sorted({path for path in paths if extension(path) in CODE_EXTENSIONS or is_test_path(path)})
    routes = {route for path in files if (route := path_to_route(path)) is not None}
    for content in contents.values():
        for route_match in CLIENT_ROUTE_PATTERN.findall(content):
            route = next((value.strip() for value in route_match if value.strip()), "")
            if route.startswith("/"):
                routes.add(route)
    routes = sorted(routes)
    components = sorted(
        path
        for path in files
        if "/components/" in f"/{path}" or path.startswith("components/")
    )
    tests = sorted(path for path in files if is_test_path(path))
    endpoints: list[dict[str, str]] = []
    seen_endpoints: set[tuple[str, str, str]] = set()
    for path, content in contents.items():
        file_api_route = api_route_from_path(path)
        for method, endpoint_path in HTTP_PATTERN.findall(content):
            key = (method.upper(), endpoint_path, path)
            if key not in seen_endpoints:
                endpoints.append({"method": method.upper(), "path": endpoint_path, "source": path})
                seen_endpoints.add(key)
        if file_api_route:
            methods = {method.upper() for method in NEXT_HANDLER_PATTERN.findall(content)} or {"ANY"}
            for method in methods:
                key = (method, file_api_route, path)
                if key not in seen_endpoints:
                    endpoints.append({"method": method, "path": file_api_route, "source": path})
                    seen_endpoints.add(key)
    endpoints.sort(key=lambda endpoint: (endpoint["path"], endpoint["method"], endpoint["source"]))
    frameworks = test_frameworks(files, contents)
    counts = {
        "files_indexed": len(files),
        "routes_detected": len(routes),
        "components_detected": len(components),
        "api_endpoints_detected": len(endpoints),
        "existing_tests_detected": len(tests),
        "recent_commits": len(commits),
        "open_pull_requests": len(pull_requests),
    }
    return {
        "kind": "github_repository_analysis",
        "repository": {"id": repository_id, "url": repository_url, "full_name": full_name, "branch": branch},
        "summary": f"Indexed {counts['files_indexed']} source and test files from {full_name} on {branch}.",
        "counts": counts,
        "tree_truncated": tree_truncated,
        "routes": routes[:200],
        "components": components[:200],
        "api_endpoints": endpoints[:200],
        "existing_tests": tests[:200],
        "test_frameworks": frameworks,
        "recent_commits": [compact_commit(commit) for commit in commits[:25]],
        "open_pull_requests": [compact_pull_request(pull_request) for pull_request in pull_requests[:50]],
    }


def generated_test_cases(analysis: dict[str, Any]) -> list[dict[str, Any]]:
    repository = analysis["repository"]
    cases: list[dict[str, Any]] = []
    seen_keys: set[str] = set()

    def add(title: str, category: str, priority: str, target: str, target_type: str) -> None:
        if len(cases) >= 120:
            return
        key = f"{repository['id']}:{repository['branch']}:{target_type}:{target}:{category}"
        if key in seen_keys:
            return
        seen_keys.add(key)
        cases.append(
            {
                "title": title,
                "framework": "playwright",
                "category": category,
                "priority": priority,
                "status": "draft",
                "code": None,
                "source_trace": {
                    "kind": "github_repository",
                    "repository_id": repository["id"],
                    "repository_url": repository["url"],
                    "branch": repository["branch"],
                    "target": target,
                    "target_type": target_type,
                    "dedupe_key": key,
                },
            }
        )

    for route in analysis.get("routes", [])[:30]:
        add(f"Smoke: {route} loads", "smoke", "high", route, "route")
        add(f"Functional flow: {route}", "functional", "medium", route, "route")
        add(f"Regression coverage: {route}", "regression", "medium", route, "route")
        add(f"Edge-case navigation: {route}", "edge_case", "low", route, "route")
    for endpoint in analysis.get("api_endpoints", [])[:25]:
        target = f"{endpoint['method']} {endpoint['path']}"
        add(f"Integration: {target}", "integration", "high", target, "api_endpoint")
        add(f"Validation boundaries: {target}", "boundary", "medium", target, "api_endpoint")
        add(f"Negative response handling: {target}", "negative", "medium", target, "api_endpoint")
        add(f"Authorization checks: {target}", "security", "high", target, "api_endpoint")
    return cases


# How each impacted file kind maps onto a test category and priority. Only kinds
# a test could meaningfully target appear here; the selector already excludes
# tests, styles and config from the gap list.
_GAP_TEST_SHAPE: dict[str, tuple[str, str]] = {
    "api": ("integration", "high"),
    "route": ("smoke", "high"),
    "page": ("smoke", "high"),
    "service": ("integration", "high"),
    "model": ("regression", "medium"),
    "hook": ("functional", "medium"),
    "component": ("functional", "medium"),
    "util": ("functional", "low"),
}


def generated_test_cases_for_gaps(
    gaps: list[dict[str, Any]],
    *,
    repository_id: str,
    repository_url: str,
    branch: str,
    limit: int = 40,
) -> list[dict[str, Any]]:
    """
    Draft test cases aimed at coverage gaps — impacted modules the selector found
    with no existing test referencing them.

    Each case carries the gap's own risk and reason in its `source_trace`, so the
    draft is traceable to the change that motivated it. Gaps are pre-sorted by
    risk upstream, so truncating at `limit` keeps the highest-risk ones.
    """
    cases: list[dict[str, Any]] = []
    seen: set[str] = set()
    for gap in gaps[:limit]:
        path = gap.get("path")
        if not isinstance(path, str) or not path:
            continue
        kind = str(gap.get("kind") or "unknown")
        category, priority = _GAP_TEST_SHAPE.get(kind, ("functional", "medium"))
        key = f"{repository_id}:{branch}:gap:{path}:{category}"
        if key in seen:
            continue
        seen.add(key)
        cases.append(
            {
                "title": f"Cover impacted {kind}: {path}",
                "framework": "playwright",
                "category": category,
                "priority": priority,
                "status": "draft",
                "code": None,
                "source_trace": {
                    "kind": "coverage_gap",
                    "repository_id": repository_id,
                    "repository_url": repository_url,
                    "branch": branch,
                    "target": path,
                    "target_type": kind,
                    "risk": gap.get("risk"),
                    "reason": gap.get("reason"),
                    "dedupe_key": key,
                },
            }
        )
    return cases
