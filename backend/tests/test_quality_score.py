"""Quality scoring: the score must reflect only real signals, never invention."""

from __future__ import annotations

from app.services.quality_score import score_quality


def _impact(risk: int, direct: int = 1) -> dict:
    return {"risk_score": risk, "risk_band": "medium", "counts": {"direct": direct}}


def test_perfect_run_scores_high_and_good():
    result = score_quality(
        execution_result={"executed": True, "total_tests": 10, "passed_tests": 10, "scope": "full"},
        selection={"gaps": []},
        impact=_impact(0),
    )
    assert result.score >= 80
    assert result.band == "good"


def test_a_run_that_never_executed_cannot_be_good():
    # Even with zero risk and no gaps, an unverified change is not "good".
    result = score_quality(
        execution_result={"executed": False, "reason": "no dependencies installed"},
        selection={"gaps": []},
        impact=_impact(0),
    )
    assert result.band != "good"
    assert "no tests executed" in result.summary
    assert "did not verify" in result.summary


def test_failures_pull_the_score_down():
    passing = score_quality(
        execution_result={"executed": True, "total_tests": 10, "passed_tests": 10},
        selection={"gaps": []},
        impact=_impact(20),
    )
    failing = score_quality(
        execution_result={"executed": True, "total_tests": 10, "passed_tests": 4},
        selection={"gaps": []},
        impact=_impact(20),
    )
    assert failing.score < passing.score


def test_coverage_gaps_lower_the_score():
    clean = score_quality(
        execution_result={"executed": True, "total_tests": 5, "passed_tests": 5},
        selection={"gaps": []},
        impact=_impact(20, direct=3),
    )
    gappy = score_quality(
        execution_result={"executed": True, "total_tests": 5, "passed_tests": 5},
        selection={"gaps": [{"path": f"m{i}.py"} for i in range(4)]},
        impact=_impact(20, direct=3),
    )
    assert gappy.score < clean.score


def test_coverage_component_absent_when_nothing_was_impacted():
    # No direct change => no coverage claim (0 gaps must not read as "covered").
    result = score_quality(
        execution_result={"executed": True, "total_tests": 3, "passed_tests": 3},
        selection={"gaps": []},
        impact=_impact(10, direct=0),
    )
    assert "coverage" not in result.components["available"]


def test_higher_change_risk_reduces_confidence():
    low = score_quality(
        execution_result={"executed": True, "total_tests": 4, "passed_tests": 4},
        selection={"gaps": []},
        impact=_impact(10),
    )
    high = score_quality(
        execution_result={"executed": True, "total_tests": 4, "passed_tests": 4},
        selection={"gaps": []},
        impact=_impact(90),
    )
    assert high.score < low.score


def test_no_signals_at_all_is_poor_not_fabricated():
    result = score_quality(execution_result={}, selection={}, impact={})
    assert result.score == 0
    assert result.band == "poor"
    assert result.components["available"] == []
