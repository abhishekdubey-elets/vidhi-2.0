import json
import re
from typing import Any
from urllib.parse import urlparse

import httpx
import yaml

HTTP_METHODS = {"get", "post", "put", "patch", "delete", "options", "head"}

# Where common frameworks expose their spec. Tried, in order, on the same host
# when the URL the user gave is not itself a spec — so pasting an API endpoint
# or the base URL still finds the document (FastAPI -> /openapi.json, etc.).
SPEC_DISCOVERY_PATHS = ("/openapi.json", "/openapi.yaml", "/swagger.json", "/v3/api-docs", "/api-docs")


class OpenAPIImportError(ValueError):
    pass


def _huggingface_space_origin(parsed) -> str | None:
    """
    A Hugging Face Space page URL (huggingface.co/spaces/<owner>/<name>) does not
    serve the app — the running app lives at <owner>-<name>.hf.space. Rewrite to
    that origin so a Space's spec is discoverable from its page URL.
    """
    if parsed.netloc.lower() not in ("huggingface.co", "www.huggingface.co"):
        return None
    parts = [segment for segment in parsed.path.split("/") if segment]
    if len(parts) >= 3 and parts[0] == "spaces":
        subdomain = re.sub(r"[^a-z0-9-]+", "-", f"{parts[1]}-{parts[2]}".lower()).strip("-")
        if subdomain:
            return f"https://{subdomain}.hf.space"
    return None


def spec_url_candidates(url: str) -> list[str]:
    """The given URL first, then common spec locations on the origins it implies."""
    candidates = [url]
    parsed = urlparse(url)

    origins: list[str] = []
    if parsed.scheme in ("http", "https") and parsed.netloc:
        origins.append(f"{parsed.scheme}://{parsed.netloc}")
    # Platform rewrites: hosts that serve the app somewhere other than the URL.
    space_origin = _huggingface_space_origin(parsed)
    if space_origin:
        origins.append(space_origin)

    for origin in origins:
        for path in SPEC_DISCOVERY_PATHS:
            candidate = f"{origin}{path}"
            if candidate not in candidates:
                candidates.append(candidate)
    return candidates


async def _fetch(url: str) -> str:
    """Fetch a URL, translating any network/HTTP failure into OpenAPIImportError."""
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(15.0), follow_redirects=True) as client:
            response = await client.get(url, headers={"accept": "application/json, application/yaml, text/yaml, */*"})
            response.raise_for_status()
            return response.text
    except httpx.HTTPStatusError as exc:
        raise OpenAPIImportError(f"HTTP {exc.response.status_code}") from exc
    except httpx.HTTPError as exc:
        raise OpenAPIImportError(exc.__class__.__name__) from exc


def parse_openapi_document(raw: str) -> dict[str, Any]:
    """Parse and shallow-validate a raw spec. Malformed input raises cleanly."""
    looks_like_html = raw.lstrip()[:1] == "<"
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        # A malformed YAML/JSON document (e.g. an HTML page) raises a YAMLError
        # here; without this catch it would escape as an unhandled 500.
        try:
            parsed = yaml.safe_load(raw)
        except yaml.YAMLError as exc:
            hint = " (it looks like an HTML page)" if looks_like_html else ""
            raise OpenAPIImportError(f"not valid JSON or YAML{hint}") from exc

    if not isinstance(parsed, dict):
        raise OpenAPIImportError("not an object" + (" (it looks like an HTML page)" if looks_like_html else ""))
    if "paths" not in parsed or not isinstance(parsed["paths"], dict):
        raise OpenAPIImportError("no 'paths' object")
    return parsed


async def load_openapi_document(url: str | None = None, content: str | None = None) -> dict[str, Any]:
    if url:
        attempts: list[str] = []
        for candidate in spec_url_candidates(url):
            try:
                return parse_openapi_document(await _fetch(candidate))
            except OpenAPIImportError as exc:
                attempts.append(f"{candidate} — {exc}")
        raise OpenAPIImportError(
            "Could not find an OpenAPI/Swagger document. Point the URL at the raw spec "
            "(for a FastAPI app that is /openapi.json), not an API endpoint or the docs page. "
            "Tried: " + "; ".join(attempts)
        )
    if content is not None and content.strip():
        return parse_openapi_document(content)
    raise OpenAPIImportError("Either url or content is required")


def iter_operations(document: dict[str, Any]) -> list[dict[str, Any]]:
    operations: list[dict[str, Any]] = []
    for path, path_item in document.get("paths", {}).items():
        if not isinstance(path_item, dict):
            continue
        for method, operation in path_item.items():
            method_lower = method.lower()
            if method_lower not in HTTP_METHODS or not isinstance(operation, dict):
                continue
            operations.append(
                {
                    "method": method_lower.upper(),
                    "path": path,
                    "operation_id": operation.get("operationId"),
                    "summary": operation.get("summary") or operation.get("description"),
                    "parameters": operation.get("parameters", []),
                    "request_body": operation.get("requestBody"),
                    "responses": operation.get("responses", {}),
                    "security": operation.get("security", document.get("security", [])),
                    "tags": operation.get("tags", []),
                }
            )
    return operations


def test_cases_for_operation(operation: dict[str, Any], framework: str) -> list[dict[str, Any]]:
    method = operation["method"]
    path = operation["path"]
    title_base = operation.get("summary") or f"{method} {path}"
    has_body = bool(operation.get("request_body"))
    has_parameters = bool(operation.get("parameters"))
    has_auth = bool(operation.get("security"))

    cases = [
        {
            "title": f"{title_base} - successful response",
            "framework": framework,
            "category": "api",
            "priority": "high" if method in {"POST", "PUT", "PATCH", "DELETE"} else "medium",
            "status": "draft",
            "code": None,
            "source_trace": {"kind": "openapi", "method": method, "path": path, "case": "success"},
        },
        {
            "title": f"{title_base} - negative response handling",
            "framework": framework,
            "category": "negative",
            "priority": "medium",
            "status": "draft",
            "code": None,
            "source_trace": {"kind": "openapi", "method": method, "path": path, "case": "negative"},
        },
    ]

    if has_parameters or has_body:
        cases.append(
            {
                "title": f"{title_base} - validation boundaries",
                "framework": framework,
                "category": "boundary",
                "priority": "medium",
                "status": "draft",
                "code": None,
                "source_trace": {"kind": "openapi", "method": method, "path": path, "case": "validation"},
            }
        )

    if has_auth:
        cases.append(
            {
                "title": f"{title_base} - authentication required",
                "framework": framework,
                "category": "security",
                "priority": "high",
                "status": "draft",
                "code": None,
                "source_trace": {"kind": "openapi", "method": method, "path": path, "case": "authentication"},
            }
        )

    return cases
