import pytest

from app.services.ai_generator import AIGenerationError, normalize_test_cases, normalized_categories


def test_normalize_test_cases_keeps_requested_categories_and_safe_fields():
    cases = normalize_test_cases(
        {
            "test_cases": [
                {"title": "Checkout succeeds", "category": "functional", "priority": "high", "code": "test('checkout', () => {})"},
                {"title": "Ignored security case", "category": "security", "priority": "critical"},
            ]
        },
        "playwright",
        ["functional"],
    )

    assert len(cases) == 1
    assert cases[0]["title"] == "Checkout succeeds"
    assert cases[0]["framework"] == "playwright"
    assert cases[0]["category"] == "functional"
    assert cases[0]["priority"] == "high"


def test_normalize_test_cases_rejects_empty_or_invalid_provider_responses():
    assert normalized_categories(["Smoke", "edge cases", "unsupported"]) == ["smoke", "edge_case"]
    with pytest.raises(AIGenerationError):
        normalize_test_cases({"test_cases": [{"title": "Only security", "category": "security"}]}, "playwright", ["functional"])
