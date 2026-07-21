import asyncio

from app.services.openapi_importer import (
    iter_operations,
    load_openapi_document,
    parse_openapi_document,
    spec_url_candidates,
    test_cases_for_operation as build_test_cases,
)
import pytest
from app.services.openapi_importer import OpenAPIImportError


def test_spec_url_candidates_appends_common_locations_on_the_same_host():
    candidates = spec_url_candidates("https://api.example.com/chat")
    assert candidates[0] == "https://api.example.com/chat"  # the given URL is tried first
    assert "https://api.example.com/openapi.json" in candidates
    assert "https://api.example.com/swagger.json" in candidates
    # No duplicates, and everything stays on the same origin.
    assert len(candidates) == len(set(candidates))
    assert all(c.startswith("https://api.example.com") for c in candidates)


def test_huggingface_space_page_url_adds_the_hf_space_app_origin():
    # A Space page URL does not serve the app; the app is on <owner>-<name>.hf.space.
    candidates = spec_url_candidates("https://huggingface.co/spaces/abhishek-elets/ai-seo-backend/openapi.json")
    assert "https://abhishek-elets-ai-seo-backend.hf.space/openapi.json" in candidates
    # A non-Space Hugging Face URL gets no rewrite.
    assert all(".hf.space" not in c for c in spec_url_candidates("https://huggingface.co/models"))


def test_parse_rejects_html_with_a_clear_message():
    with pytest.raises(OpenAPIImportError) as exc:
        parse_openapi_document("<html>\n<head>\n\t<title>x</title>\n</head></html>")
    assert "HTML" in str(exc.value)


def test_load_openapi_document_from_yaml_content():
    document = asyncio.run(load_openapi_document(
        content="""
openapi: 3.0.0
info:
  title: Sample API
  version: 1.0.0
paths:
  /users:
    get:
      summary: List users
      responses:
        '200':
          description: OK
    post:
      summary: Create user
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
      security:
        - bearerAuth: []
      responses:
        '201':
          description: Created
"""
    ))

    operations = iter_operations(document)
    assert len(operations) == 2
    assert operations[0]["method"] == "GET"
    assert operations[1]["method"] == "POST"


def test_test_cases_for_operation_reflect_operation_requirements():
    operation = {
        "method": "POST",
        "path": "/users",
        "summary": "Create user",
        "parameters": [],
        "request_body": {"required": True},
        "security": [{"bearerAuth": []}],
    }

    cases = build_test_cases(operation, "playwright")
    categories = {case["category"] for case in cases}

    assert {"api", "negative", "boundary", "security"}.issubset(categories)
    assert all(case["source_trace"]["path"] == "/users" for case in cases)
