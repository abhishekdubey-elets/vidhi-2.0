"""
Risk-ordered test selection.

Decides which of a repository's existing tests to run for a given change set,
and where coverage is thin enough to justify generating new ones. The goal is
not to run less for its own sake — it is to run the tests that could plausibly
fail because of *this* change, and to be able to say why each one was chosen.

Selection is conservative by design. When the evidence linking a test to the
change is weak, the test is still selected and labelled as such; only tests with
no discernible relationship are skipped. Wrongly skipping a test that would have
caught a regression is far more expensive than running it.
"""

from __future__ import annotations

import re
from dataclasses import asdict, dataclass, field

from app.services.impact_analysis import ImpactAnalysis

# Average wall-clock cost assumed per test file when no history exists. Used
# only for the "time saved" estimate, which is reported as an estimate.
DEFAULT_TEST_SECONDS = 8.0

STOPWORDS = {
    "test",
    "tests",
    "spec",
    "specs",
    "e2e",
    "unit",
    "integration",
    "index",
    "page",
    "app",
    "src",
    "lib",
    "components",
    "component",
    "utils",
    "helpers",
}


def _tokens(path: str) -> set[str]:
    """Meaningful identifier tokens from a path, for name-similarity matching."""
    stem = path.rsplit("/", 1)[-1]
    stem = re.sub(r"\.(test|spec)\b", "", stem)
    stem = stem.rsplit(".", 1)[0]
    raw = re.split(r"[^a-zA-Z0-9]+", f"{path.rsplit('/', 1)[0]}/{stem}")
    return {token.lower() for token in raw if len(token) > 2 and token.lower() not in STOPWORDS}


@dataclass
class SelectedTest:
    path: str
    score: int
    reasons: list[str] = field(default_factory=list)
    confidence: str = "medium"  # high | medium | low


@dataclass
class CoverageGap:
    path: str
    kind: str
    risk: int
    reason: str


@dataclass
class TestPlan:
    selected: list[SelectedTest]
    skipped: list[str]
    gaps: list[CoverageGap]
    strategy: str  # targeted | full | none
    rationale: str
    estimated_seconds_saved: float
    counts: dict[str, int]

    def to_dict(self) -> dict:
        return {
            "selected": [asdict(item) for item in self.selected],
            "skipped": self.skipped,
            "gaps": [asdict(item) for item in self.gaps],
            "strategy": self.strategy,
            "rationale": self.rationale,
            "estimated_seconds_saved": round(self.estimated_seconds_saved, 1),
            "counts": self.counts,
        }


def select_tests(
    analysis: ImpactAnalysis,
    test_files: list[str],
    *,
    historical_failures: dict[str, int] | None = None,
    flaky_tests: set[str] | None = None,
    average_seconds: dict[str, float] | None = None,
    full_run_threshold: int = 70,
) -> TestPlan:
    """
    Build an execution plan from an impact analysis and the repository's tests.

    `historical_failures` (test path -> failure count) and `flaky_tests` come
    from stored execution history; both are optional, and their absence only
    removes a ranking signal rather than changing correctness.
    """
    historical_failures = historical_failures or {}
    flaky_tests = flaky_tests or set()
    average_seconds = average_seconds or {}
    tests = sorted({path.replace("\\", "/") for path in test_files if path})

    if not tests:
        return TestPlan(
            selected=[],
            skipped=[],
            gaps=_coverage_gaps(analysis, covered=set()),
            strategy="none",
            rationale="The repository contains no detected test files, so there is nothing to select.",
            estimated_seconds_saved=0.0,
            counts={"available": 0, "selected": 0, "skipped": 0, "gaps": 0},
        )

    # A high-risk change set is not the moment to be clever. Run everything.
    if analysis.risk_score >= full_run_threshold:
        selected = [
            SelectedTest(
                path=path,
                score=100,
                reasons=[f"change set risk is {analysis.risk_score} (>= {full_run_threshold}); running the full suite"],
                confidence="high",
            )
            for path in tests
        ]
        return TestPlan(
            selected=selected,
            skipped=[],
            gaps=_coverage_gaps(analysis, covered=set()),
            strategy="full",
            rationale=(
                f"Risk scored {analysis.risk_score}/100, at or above the {full_run_threshold} threshold. "
                "Running the full suite rather than a targeted subset so nothing is missed."
            ),
            estimated_seconds_saved=0.0,
            counts={"available": len(tests), "selected": len(tests), "skipped": 0, "gaps": 0},
        )

    impacted_paths = {item.path: item for item in analysis.impacted}
    impacted_tokens = {path: _tokens(path) for path in impacted_paths}

    scored: list[SelectedTest] = []
    skipped: list[str] = []
    covered: set[str] = set()

    for test_path in tests:
        reasons: list[str] = []
        score = 0
        test_tokens = _tokens(test_path)

        # 1. The test file itself changed — always run it.
        if test_path in impacted_paths and impacted_paths[test_path].change_type == "direct":
            score += 60
            reasons.append("the test file itself was modified")

        # 2. The test imports something impacted (strongest non-trivial signal).
        for source, targets in _iter_edges(analysis.dependency_graph):
            if source != test_path:
                continue
            for target in targets:
                if target in impacted_paths:
                    item = impacted_paths[target]
                    weight = 45 if item.change_type == "direct" else 25
                    score += weight
                    reasons.append(f"imports impacted module {target}")
                    covered.add(target)
                    break

        # 3. Name similarity: checkout.test.ts <-> checkout/page.tsx.
        best_overlap = 0
        best_match = None
        for path, tokens in impacted_tokens.items():
            overlap = len(test_tokens & tokens)
            if overlap > best_overlap:
                best_overlap, best_match = overlap, path
        if best_overlap >= 1 and best_match:
            score += min(30, best_overlap * 15)
            reasons.append(f"name overlaps impacted module {best_match}")
            covered.add(best_match)

        # 4. Shares a concern with the change set.
        for concern in analysis.concerns:
            if concern.split("_")[0] in test_path.lower():
                score += 12
                reasons.append(f"covers '{concern}', which this change touches")
                break

        # 5. History: tests that have failed before are worth re-running.
        failures = historical_failures.get(test_path, 0)
        if failures:
            score += min(20, failures * 5)
            reasons.append(f"failed {failures} time{'s' if failures != 1 else ''} previously")

        # 6. Flaky tests are included, but flagged so the report can discount them.
        if test_path in flaky_tests:
            score += 5
            reasons.append("previously flagged as flaky; included to confirm stability")

        if score <= 0:
            skipped.append(test_path)
            continue

        confidence = "high" if score >= 60 else "medium" if score >= 25 else "low"
        scored.append(SelectedTest(path=test_path, score=min(100, score), reasons=reasons, confidence=confidence))

    scored.sort(key=lambda item: (-item.score, item.path))

    saved = sum(average_seconds.get(path, DEFAULT_TEST_SECONDS) for path in skipped)

    if not scored:
        # Nothing matched. Rather than run nothing, fall back to the full suite —
        # a silent no-op run is indistinguishable from a passing one.
        return TestPlan(
            selected=[
                SelectedTest(
                    path=path,
                    score=1,
                    reasons=["no targeted match found; running the full suite rather than nothing"],
                    confidence="low",
                )
                for path in tests
            ],
            skipped=[],
            gaps=_coverage_gaps(analysis, covered=set()),
            strategy="full",
            rationale=(
                "No test could be linked to the change set. Falling back to the full suite, "
                "because an empty run would report success without having verified anything."
            ),
            estimated_seconds_saved=0.0,
            counts={"available": len(tests), "selected": len(tests), "skipped": 0, "gaps": 0},
        )

    gaps = _coverage_gaps(analysis, covered)

    return TestPlan(
        selected=scored,
        skipped=skipped,
        gaps=gaps,
        strategy="targeted",
        rationale=(
            f"Risk scored {analysis.risk_score}/100 ({analysis.risk_band}). "
            f"Selected {len(scored)} of {len(tests)} tests linked to the change set; "
            f"{len(skipped)} had no detectable relationship."
        ),
        estimated_seconds_saved=saved,
        counts={
            "available": len(tests),
            "selected": len(scored),
            "skipped": len(skipped),
            "gaps": len(gaps),
            "high_confidence": sum(1 for item in scored if item.confidence == "high"),
        },
    )


def _iter_edges(graph: dict):
    """Group serialised graph edges by source."""
    grouped: dict[str, list[str]] = {}
    for edge in graph.get("edges", []):
        grouped.setdefault(edge["source"], []).append(edge["target"])
    return grouped.items()


def _coverage_gaps(analysis: ImpactAnalysis, covered: set[str]) -> list[CoverageGap]:
    """
    Impacted modules with no test pointing at them.

    These are what test generation should target; ordering by risk means the
    generator spends its budget where a regression would hurt most.
    """
    gaps = [
        CoverageGap(
            path=item.path,
            kind=item.kind,
            risk=item.risk,
            reason="impacted by this change with no existing test referencing it",
        )
        for item in analysis.impacted
        if item.path not in covered
        and item.kind not in {"test", "style", "config", "unknown"}
        and item.change_type == "direct"
    ]
    gaps.sort(key=lambda gap: (-gap.risk, gap.path))
    return gaps[:25]
