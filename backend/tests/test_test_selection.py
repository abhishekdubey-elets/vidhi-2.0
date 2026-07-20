from app.services.dependency_graph import build_dependency_graph
from app.services.impact_analysis import analyze_impact
from app.services.test_selection import select_tests


def build(contents, changed):
    graph = build_dependency_graph(contents)
    return analyze_impact(changed, graph, contents)


def test_selects_the_test_that_imports_the_changed_module():
    contents = {
        "lib/pricing.ts": "export const total = () => 1;",
        "lib/format.ts": "export const pad = () => '';",
        "tests/pricing.test.ts": 'import { total } from "../lib/pricing";',
        "tests/format.test.ts": 'import { pad } from "../lib/format";',
    }
    analysis = build(contents, ["lib/pricing.ts"])

    plan = select_tests(analysis, ["tests/pricing.test.ts", "tests/format.test.ts"])
    selected = {item.path for item in plan.selected}

    assert "tests/pricing.test.ts" in selected
    assert "tests/format.test.ts" in plan.skipped
    assert plan.strategy == "targeted"


def test_every_selected_test_explains_why_it_was_chosen():
    contents = {
        "lib/pricing.ts": "export const total = () => 1;",
        "tests/pricing.test.ts": 'import { total } from "../lib/pricing";',
    }
    analysis = build(contents, ["lib/pricing.ts"])

    plan = select_tests(analysis, ["tests/pricing.test.ts"])

    for item in plan.selected:
        assert item.reasons, f"{item.path} selected with no reason"
        assert item.confidence in {"high", "medium", "low"}


def test_high_risk_change_forces_a_full_run():
    contents = {"backend/app/db/models.py": "class Invoice: stripe_subscription_id = None"}
    analysis = build(contents, ["backend/app/db/models.py"])
    analysis.risk_score = 85  # simulate a high-risk change set

    plan = select_tests(analysis, ["a.test.ts", "b.test.ts", "c.test.ts"])

    assert plan.strategy == "full"
    assert len(plan.selected) == 3
    assert plan.skipped == []
    assert "full suite" in plan.rationale.lower()


def test_falls_back_to_full_suite_rather_than_running_nothing():
    """An empty run reports success without verifying anything — never do it."""
    contents = {"lib/pricing.ts": "export const total = () => 1;"}
    analysis = build(contents, ["lib/pricing.ts"])

    plan = select_tests(analysis, ["tests/unrelated-thing.test.ts"])

    assert plan.strategy == "full"
    assert len(plan.selected) == 1
    assert "without having verified" in plan.rationale


def test_repository_with_no_tests_reports_gaps_not_a_failure():
    contents = {"app/checkout/page.tsx": "export default function Page() { return null; }"}
    analysis = build(contents, ["app/checkout/page.tsx"])

    plan = select_tests(analysis, [])

    assert plan.strategy == "none"
    assert plan.selected == []
    assert any(gap.path == "app/checkout/page.tsx" for gap in plan.gaps)


def test_modified_test_file_is_always_selected_with_high_confidence():
    contents = {"tests/checkout.test.ts": "it('works', () => {});"}
    analysis = build(contents, ["tests/checkout.test.ts"])

    plan = select_tests(analysis, ["tests/checkout.test.ts"])

    assert plan.selected[0].confidence == "high"
    assert any("itself was modified" in reason for reason in plan.selected[0].reasons)


def test_historical_failures_raise_a_test_up_the_order():
    contents = {
        "lib/pricing.ts": "export const total = () => 1;",
        "tests/pricing.test.ts": 'import { total } from "../lib/pricing";',
        "tests/checkout.test.ts": 'import { total } from "../lib/pricing";',
    }
    analysis = build(contents, ["lib/pricing.ts"])

    plan = select_tests(
        analysis,
        ["tests/pricing.test.ts", "tests/checkout.test.ts"],
        historical_failures={"tests/checkout.test.ts": 3},
    )
    top = plan.selected[0]

    assert top.path == "tests/checkout.test.ts"
    assert any("failed 3 times previously" in reason for reason in top.reasons)


def test_flaky_tests_are_included_and_labelled():
    contents = {
        "lib/pricing.ts": "export const total = () => 1;",
        "tests/pricing.test.ts": 'import { total } from "../lib/pricing";',
    }
    analysis = build(contents, ["lib/pricing.ts"])

    plan = select_tests(analysis, ["tests/pricing.test.ts"], flaky_tests={"tests/pricing.test.ts"})

    assert any("flaky" in reason for reason in plan.selected[0].reasons)


def test_coverage_gaps_exclude_modules_a_test_already_covers():
    contents = {
        "lib/pricing.ts": "export const total = () => 1;",
        "tests/pricing.test.ts": 'import { total } from "../lib/pricing";',
    }
    analysis = build(contents, ["lib/pricing.ts"])

    plan = select_tests(analysis, ["tests/pricing.test.ts"])

    assert "lib/pricing.ts" not in {gap.path for gap in plan.gaps}


def test_time_saved_is_estimated_from_skipped_tests_only():
    contents = {
        "lib/pricing.ts": "export const total = () => 1;",
        "lib/format.ts": "export const pad = () => '';",
        "tests/pricing.test.ts": 'import { total } from "../lib/pricing";',
        "tests/format.test.ts": 'import { pad } from "../lib/format";',
    }
    analysis = build(contents, ["lib/pricing.ts"])

    plan = select_tests(
        analysis,
        ["tests/pricing.test.ts", "tests/format.test.ts"],
        average_seconds={"tests/format.test.ts": 30.0},
    )

    assert plan.skipped == ["tests/format.test.ts"]
    assert plan.estimated_seconds_saved == 30.0


def test_plan_serialises_for_persistence():
    contents = {
        "lib/pricing.ts": "export const total = () => 1;",
        "tests/pricing.test.ts": 'import { total } from "../lib/pricing";',
    }
    analysis = build(contents, ["lib/pricing.ts"])

    payload = select_tests(analysis, ["tests/pricing.test.ts"]).to_dict()

    assert set(payload) >= {"selected", "skipped", "gaps", "strategy", "rationale", "counts"}
    assert payload["selected"][0]["reasons"]
