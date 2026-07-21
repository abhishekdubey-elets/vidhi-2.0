"""
Composite quality score for one pipeline run.

The score answers a single question a reviewer actually has — *how much has this
change been de-risked?* — and answers it only from signals the run genuinely
produced: whether the selected tests passed, whether impacted code was left
untested, and how risky the change set was to begin with.

Every component carries the number that produced it and a plain-language reason,
and the composite is a weighted mean over *available* components only. When a
signal is missing — most importantly, when no tests actually executed — its
component is absent rather than defaulted, and the summary says so. A run that
verified nothing must never read as high quality.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field


@dataclass
class ScoreComponent:
    name: str
    value: int  # 0-100
    weight: float
    detail: str


@dataclass
class QualityScoreResult:
    score: int  # 0-100
    band: str  # good | fair | poor
    summary: str
    components: dict = field(default_factory=dict)

    def to_dict(self) -> dict:
        return asdict(self)


def _band(score: int, *, executed: bool) -> str:
    # A run that never executed a test cannot earn the top band, however clean
    # the change looked — "good" here would claim verification that did not happen.
    if score >= 80 and executed:
        return "good"
    if score >= 55:
        return "fair"
    return "poor"


def _int(value: object) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return int(value)
    return None


def score_quality(
    *,
    execution_result: dict | None,
    selection: dict | None,
    impact: dict | None,
) -> QualityScoreResult:
    """
    Compose a quality score from a run's execution, selection and impact data.

    All three inputs are the plain dicts stored on the plan, so this is pure and
    trivially unit-testable. Any of them may be empty; the score degrades to the
    signals that remain rather than failing.
    """
    execution_result = execution_result or {}
    selection = selection or {}
    impact = impact or {}

    components: list[ScoreComponent] = []
    executed = bool(execution_result.get("executed"))

    # 1. Test pass rate — the strongest signal, but only when tests truly ran.
    total = _int(execution_result.get("total_tests")) or 0
    if executed and total > 0:
        passed = _int(execution_result.get("passed_tests")) or 0
        value = round(passed / total * 100)
        scope = execution_result.get("scope", "full")
        components.append(
            ScoreComponent(
                name="test_pass_rate",
                value=value,
                weight=5.0,
                detail=f"{passed} of {total} selected tests passed ({scope} run)",
            )
        )

    # 2. Change confidence — the inverse of the assessed regression risk.
    risk_score = _int(impact.get("risk_score"))
    if risk_score is not None:
        band = impact.get("risk_band") or "unknown"
        components.append(
            ScoreComponent(
                name="change_confidence",
                value=max(0, 100 - risk_score),
                weight=3.0,
                detail=f"change set risk scored {risk_score}/100 ({band})",
            )
        )

    # 3. Coverage of impacted code — only meaningful when the change actually
    #    touched testable modules. No change touched => no coverage claim.
    counts = impact.get("counts") if isinstance(impact.get("counts"), dict) else {}
    direct = _int(counts.get("direct")) or 0
    gaps = selection.get("gaps") if isinstance(selection.get("gaps"), list) else []
    gap_count = len(gaps)
    if direct > 0:
        if gap_count == 0:
            components.append(
                ScoreComponent(
                    name="coverage",
                    value=100,
                    weight=2.0,
                    detail="every impacted module has a test referencing it",
                )
            )
        else:
            components.append(
                ScoreComponent(
                    name="coverage",
                    value=max(20, 100 - gap_count * 12),
                    weight=2.0,
                    detail=f"{gap_count} impacted module{'s' if gap_count != 1 else ''} have no existing test",
                )
            )

    if not components:
        return QualityScoreResult(
            score=0,
            band="poor",
            summary="This run produced no measurable quality signal.",
            components={"components": [], "available": []},
        )

    weight_total = sum(component.weight for component in components)
    score = round(sum(component.value * component.weight for component in components) / weight_total)
    band = _band(score, executed=executed)

    # An honest one-line verdict, assembled from what was actually measured.
    parts: list[str] = []
    if executed and total > 0:
        parts.append(f"{execution_result.get('passed_tests', 0)}/{total} tests passed")
    else:
        reason = execution_result.get("reason")
        parts.append("no tests executed" + (f" ({reason})" if reason else ""))
    if risk_score is not None:
        parts.append(f"{impact.get('risk_band', 'unknown')} change risk")
    if direct > 0:
        parts.append(f"{gap_count} coverage gap{'s' if gap_count != 1 else ''}")
    summary = f"Quality {score}/100 ({band}) — " + "; ".join(parts) + "."
    if not executed:
        summary += " Score reflects change risk and coverage only, since execution did not verify the change."

    return QualityScoreResult(
        score=score,
        band=band,
        summary=summary,
        components={
            "components": [asdict(component) for component in components],
            "available": [component.name for component in components],
            "weighted_from": len(components),
        },
    )
