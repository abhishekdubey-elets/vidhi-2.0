from app.services.repository_analyzer import analyze_repository, generated_test_cases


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
