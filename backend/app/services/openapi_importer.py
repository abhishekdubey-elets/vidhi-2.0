import json
from typing import Any

import httpx
import yaml

HTTP_METHODS = {"get", "post", "put", "patch", "delete", "options", "head"}


class OpenAPIImportError(ValueError):
    pass


async def load_openapi_document(url: str | None = None, content: str | None = None) -> dict[str, Any]:
    if not url and not content:
        raise OpenAPIImportError("Either url or content is required")

    raw = content
    if url:
        # Network failures are translated to OpenAPIImportError so the route
        # returns a clean 422 (with CORS headers) rather than an unhandled 500,
        # which the browser reports only as "cannot reach the API".
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(15.0), follow_redirects=True) as client:
                response = await client.get(url)
                response.raise_for_status()
                raw = response.text
        except httpx.HTTPStatusError as exc:
            raise OpenAPIImportError(
                f"The URL returned HTTP {exc.response.status_code}. Point it directly at a raw "
                "OpenAPI/Swagger JSON or YAML document."
            ) from exc
        except httpx.HTTPError as exc:
            raise OpenAPIImportError(
                f"Could not fetch the URL ({exc.__class__.__name__}). Check that it is reachable."
            ) from exc

    assert raw is not None
    looks_like_html = raw.lstrip()[:1] == "<"
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        # A malformed YAML/JSON document (e.g. an HTML error page) raises a
        # YAMLError here; without this catch it would escape as a 500.
        try:
            parsed = yaml.safe_load(raw)
        except yaml.YAMLError as exc:
            hint = (
                " It looks like an HTML page, not a spec — make sure the URL points to the raw document."
                if looks_like_html
                else ""
            )
            raise OpenAPIImportError(f"The document is not valid JSON or YAML.{hint}") from exc

    if not isinstance(parsed, dict):
        hint = " It looks like an HTML page rather than an OpenAPI document." if looks_like_html else ""
        raise OpenAPIImportError(f"The OpenAPI document must be an object.{hint}")
    if "paths" not in parsed or not isinstance(parsed["paths"], dict):
        raise OpenAPIImportError("The OpenAPI document must contain a 'paths' object.")
    return parsed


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
