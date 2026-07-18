import asyncio

from app.services.openapi_importer import iter_operations, load_openapi_document, test_cases_for_operation as build_test_cases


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
