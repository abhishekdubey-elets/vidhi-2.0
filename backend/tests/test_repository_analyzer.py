from app.services.repository_analyzer import (
    analyze_repository,
    generated_test_cases,
    generated_test_cases_for_gaps,
)


def test_gap_cases_are_traceable_to_the_coverage_gap_that_motivated_them():
    gaps = [
        {"path": "app/services/payments.py", "kind": "service", "risk": 54, "reason": "impacted, untested"},
        {"path": "components/checkout.tsx", "kind": "component", "risk": 20, "reason": "impacted, untested"},
    ]
    cases = generated_test_cases_for_gaps(
        gaps, repository_id="r1", repository_url="https://x/r.git", branch="feature"
    )

    assert len(cases) == 2
    first = cases[0]
    assert first["status"] == "draft"
    assert first["source_trace"]["kind"] == "coverage_gap"
    assert first["source_trace"]["target"] == "app/services/payments.py"
    assert first["source_trace"]["risk"] == 54
    # A service gap becomes a high-priority integration draft.
    assert (first["category"], first["priority"]) == ("integration", "high")
    # Dedupe keys are unique so the worker's cross-batch dedupe cannot collapse them.
    assert len({case["source_trace"]["dedupe_key"] for case in cases}) == 2


def test_gap_cases_skip_malformed_entries():
    gaps = [{"kind": "service"}, {"path": ""}, {"path": "a.py", "kind": "util", "risk": 1}]
    cases = generated_test_cases_for_gaps(
        gaps, repository_id="r1", repository_url="https://x/r.git", branch="b"
    )
    # Only the one well-formed entry survives; the two malformed ones are dropped.
    assert len(cases) == 1
    assert cases[0]["source_trace"]["target"] == "a.py"


def test_gap_case_limit_bounds_how_many_gaps_are_considered():
    # Gaps arrive pre-sorted by risk, so slicing the top-N inputs keeps the
    # highest-risk ones rather than an arbitrary subset.
    gaps = [{"path": f"m{i}.py", "kind": "util", "risk": 10 - i} for i in range(5)]
    cases = generated_test_cases_for_gaps(
        gaps, repository_id="r1", repository_url="https://x/r.git", branch="b", limit=2
    )
    assert [case["source_trace"]["target"] for case in cases] == ["m0.py", "m1.py"]


def test_analyzer_detects_repository_structure_and_generates_traceable_drafts():
    analysis = analyze_repository(
        repository_id="repository-id",
        repository_url="https://github.com/example/storefront.git",
        full_name="example/storefront",
        branch="main",
        paths=[
            "app/page.tsx",
            "app/checkout/page.tsx",
            "app/api/orders/route.ts",
            "components/cart-summary.tsx",
            "tests/checkout.spec.ts",
        ],
        contents={
            "app/api/orders/route.ts": "export async function GET() {}\nexport async function POST() {}",
            "tests/checkout.spec.ts": 'import { test } from "@playwright/test";',
        },
        tree_truncated=False,
        commits=[{"sha": "1234567890abcdef", "commit": {"message": "Add checkout", "author": {"date": "2026-07-19T00:00:00Z"}}}],
        pull_requests=[{"number": 7, "title": "Improve checkout", "html_url": "https://github.com/example/storefront/pull/7"}],
    )

    assert analysis["routes"] == ["/", "/checkout"]
    assert analysis["components"] == ["components/cart-summary.tsx"]
    assert {f"{item['method']} {item['path']}" for item in analysis["api_endpoints"]} == {"GET /orders", "POST /orders"}
    assert analysis["test_frameworks"] == ["playwright"]
    assert analysis["counts"]["existing_tests_detected"] == 1

    cases = generated_test_cases(analysis)
    categories = {case["category"] for case in cases}
    assert {"smoke", "functional", "regression", "edge_case", "integration", "boundary", "negative", "security"}.issubset(categories)
    assert all(case["source_trace"]["repository_id"] == "repository-id" for case in cases)


def test_analyzer_detects_client_router_paths():
    analysis = analyze_repository(
        repository_id="repository-id",
        repository_url="https://github.com/example/client.git",
        full_name="example/client",
        branch="main",
        paths=["src/App.tsx", "src/router.tsx"],
        contents={
            "src/App.tsx": '<Routes><Route path="/settings" element={<Settings />} /></Routes>',
            "src/router.tsx": 'const routes = [{ path: "/projects" }];',
        },
        tree_truncated=False,
        commits=[],
        pull_requests=[],
    )

    assert analysis["routes"] == ["/projects", "/settings"]
