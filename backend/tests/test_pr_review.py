"""The composed PR review must report the run's real results and nothing more."""

from __future__ import annotations

from app.services.pr_review import compose_pr_review


def _base(**overrides):
    payload = dict(
        branch="feature/x",
        analysis={"counts": {"routes_detected": 2, "api_endpoints_detected": 3}},
        impact={
            "summary": "Detected 1 changed file touching service.",
            "risk_score": 58,
            "risk_band": "medium",
            "counts": {"changed": 1, "impacted": 2, "direct": 1, "dependent": 1},
            "concerns": {"payments": ["app/pay.py: path contains 'payment'"]},
        },
        selection={
            "strategy": "targeted",
            "counts": {"available": 5, "selected": 2, "skipped": 3},
            "estimated_seconds_saved": 24.0,
            "selected": [{"path": "tests/pay.spec.ts", "reasons": ["imports impacted module app/pay.py"]}],
            "gaps": [{"path": "app/pay.py", "kind": "service", "risk": 40}],
        },
        execution_result={
            "executed": True,
            "total_tests": 4,
            "passed_tests": 3,
            "failed_tests": 1,
            "skipped_tests": 0,
            "scope": "targeted",
            "sandbox": "docker",
        },
        quality={"score": 68, "band": "fair", "summary": "Quality 68/100 (fair) — 3/4 tests passed."},
        created_test_cases=6,
    )
    payload.update(overrides)
    return payload


def test_review_reports_quality_impact_execution_and_selection():
    review = compose_pr_review(**_base())
    assert "Quality 68/100 (fair)" in review
    assert "medium" in review and "58/100" in review
    assert "payments" in review  # concern surfaced with its evidence
    assert "3/4 passed" in review
    assert "targeted" in review
    assert "tests/pay.spec.ts" in review
    assert "app/pay.py" in review  # coverage gap listed
    assert "Created **6** draft test cases" in review


def test_not_executed_is_stated_plainly_not_hidden():
    review = compose_pr_review(
        **_base(
            execution_result={"executed": False, "reason": "dependencies not installed"},
        )
    )
    assert "Not executed" in review
    assert "dependencies not installed" in review
    # Must not claim any tests passed when none ran.
    assert "passed" not in review.split("### Tests executed")[1].split("###")[0]


def test_no_concerns_section_when_none_detected():
    review = compose_pr_review(**_base(impact={"summary": "No concerns.", "risk_score": 5, "risk_band": "low", "counts": {"changed": 1, "impacted": 1, "direct": 1, "dependent": 0}, "concerns": {}}))
    assert "Concerns flagged" not in review


def test_no_gaps_message_when_all_impacted_modules_covered():
    review = compose_pr_review(**_base(selection={"strategy": "full", "counts": {"available": 3, "selected": 3, "skipped": 0}, "gaps": [], "selected": []}))
    assert "No untested impacted modules were found." in review


def test_singular_grammar_for_one_draft():
    review = compose_pr_review(**_base(created_test_cases=1))
    assert "Created **1** draft test case " in review
