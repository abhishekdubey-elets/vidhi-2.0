from __future__ import annotations

import json
from typing import Any

from openai import APIError, AsyncOpenAI, OpenAIError

from app.core.config import get_settings

MAX_CASES = 60
VALID_CATEGORIES = {
    "smoke",
    "functional",
    "regression",
    "integration",
    "api",
    "ui",
    "accessibility",
    "negative",
    "boundary",
    "security",
    "performance",
    "edge_case",
}


class AIGenerationError(RuntimeError):
    pass


def normalized_categories(categories: list[str]) -> list[str]:
    normalized = []
    for category in categories:
        value = category.strip().lower().replace(" ", "_")
        if value == "edge_cases":
            value = "edge_case"
        if value in VALID_CATEGORIES and value not in normalized:
            normalized.append(value)
    return normalized or ["functional", "regression", "smoke", "negative", "boundary"]


def normalize_test_cases(payload: Any, framework: str, categories: list[str]) -> list[dict[str, Any]]:
    if not isinstance(payload, dict) or not isinstance(payload.get("test_cases"), list):
        raise AIGenerationError("AI provider returned an invalid test-case response")
    cases: list[dict[str, Any]] = []
    for raw_case in payload["test_cases"][:MAX_CASES]:
        if not isinstance(raw_case, dict):
            continue
        title = raw_case.get("title")
        category = str(raw_case.get("category") or "functional").strip().lower().replace(" ", "_")
        priority = str(raw_case.get("priority") or "medium").strip().lower()
        if not isinstance(title, str) or not title.strip() or category not in categories:
            continue
        if priority not in {"low", "medium", "high", "critical"}:
            priority = "medium"
        code = raw_case.get("code")
        cases.append(
            {
                "title": title.strip()[:500],
                "framework": framework,
                "category": category,
                "priority": priority,
                "status": "draft",
                "code": code.strip()[:20_000] if isinstance(code, str) and code.strip() else None,
                "source_trace": {
                    "kind": "ai_test_generation",
                    "rationale": str(raw_case.get("rationale") or "")[:2_000],
                    "expected_result": str(raw_case.get("expected_result") or "")[:2_000],
                },
            }
        )
    if not cases:
        raise AIGenerationError("AI provider did not return test cases in the requested categories")
    return cases


async def generate_test_cases(context: str, framework: str, categories: list[str]) -> tuple[str, list[dict[str, Any]]]:
    settings = get_settings()
    if not settings.openai_api_key:
        raise AIGenerationError("QAUTOAI_OPENAI_API_KEY is not configured")
    client = AsyncOpenAI(api_key=settings.openai_api_key)
    requested_categories = normalized_categories(categories)
    prompt = {
        "task": "Generate software QA test cases from the supplied product context.",
        "framework": framework,
        "categories": requested_categories,
        "context": context,
        "response_schema": {
            "summary": "short string",
            "test_cases": [
                {
                    "title": "string",
                    "category": "one requested category",
                    "priority": "low|medium|high|critical",
                    "expected_result": "string",
                    "rationale": "string",
                    "code": "optional executable test code for the requested framework",
                }
            ],
        },
        "rules": [
            "Return JSON only.",
            "Return test cases only for the requested categories.",
            "Do not invent URLs, credentials, selectors, API responses, or production data not present in the context.",
            "Use concise, independently actionable titles.",
        ],
    }
    try:
        response = await client.chat.completions.create(
            model=settings.openai_model,
            messages=[
                {"role": "system", "content": "You are a senior QA engineer. Return valid JSON only."},
                {"role": "user", "content": json.dumps(prompt)},
            ],
            response_format={"type": "json_object"},
            temperature=0.2,
        )
    except (APIError, OpenAIError) as exc:
        raise AIGenerationError("AI provider request failed") from exc
    content = response.choices[0].message.content if response.choices else None
    if not content:
        raise AIGenerationError("AI provider returned an empty response")
    try:
        payload = json.loads(content)
    except json.JSONDecodeError as exc:
        raise AIGenerationError("AI provider returned malformed JSON") from exc
    cases = normalize_test_cases(payload, framework, requested_categories)
    summary = payload.get("summary") if isinstance(payload, dict) else None
    return (str(summary).strip()[:2_000] if isinstance(summary, str) and summary.strip() else f"Generated {len(cases)} draft test cases.", cases)
