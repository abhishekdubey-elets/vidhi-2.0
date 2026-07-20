from app.services.dependency_graph import build_dependency_graph
from app.services.impact_analysis import analyze_impact, classify_file, detect_concerns


def test_classification_covers_the_common_conventions():
    assert classify_file("app/checkout/page.tsx") == "route"
    assert classify_file("app/api/orders/route.ts") == "api"
    assert classify_file("components/cart-summary.tsx") == "component"
    assert classify_file("hooks/use-cart.ts") == "hook"
    assert classify_file("backend/app/db/models.py") == "model"
    assert classify_file("backend/app/services/scanner.py") == "service"
    assert classify_file("lib/format.ts") == "util"
    assert classify_file("app/checkout/page.test.tsx") == "test"
    assert classify_file("package.json") == "config"


def test_tests_are_classified_before_anything_else():
    """A test living under /api/ is a test, not an API handler."""
    assert classify_file("app/api/orders/route.test.ts") == "test"


def test_concerns_record_the_evidence_that_triggered_them():
    concerns = detect_concerns("app/checkout/payment.tsx", "const applyCoupon = (discount) => refund(discount);")

    assert "payments" in concerns
    assert any("path contains 'checkout'" in e for e in concerns["payments"])
    assert any("coupon" in e for e in concerns["payments"])


def test_no_concern_is_reported_without_evidence():
    assert detect_concerns("lib/format.ts", "export const pad = (n) => String(n);") == {}


def test_direct_change_and_its_dependents_are_both_impacted():
    contents = {
        "app/checkout/page.tsx": 'import { total } from "../../lib/pricing";',
        "app/cart/page.tsx": 'import { total } from "../../lib/pricing";',
        "lib/pricing.ts": "export const total = (items) => items.length;",
    }
    graph = build_dependency_graph(contents)

    analysis = analyze_impact(["lib/pricing.ts"], graph, contents)
    paths = {item.path: item for item in analysis.impacted}

    assert paths["lib/pricing.ts"].change_type == "direct"
    assert paths["app/checkout/page.tsx"].change_type == "dependent"
    assert paths["app/cart/page.tsx"].change_type == "dependent"
    assert paths["app/checkout/page.tsx"].depth == 1


def test_direct_change_outranks_being_a_dependent():
    contents = {"a.ts": 'import "./b";', "b.ts": "export const b = 1;"}
    graph = build_dependency_graph(contents)

    analysis = analyze_impact(["a.ts", "b.ts"], graph, contents)
    kinds = {item.path: item.change_type for item in analysis.impacted}

    assert kinds == {"a.ts": "direct", "b.ts": "direct"}


def test_payment_change_scores_higher_than_a_stylesheet_change():
    contents = {
        "app/checkout/payment.tsx": "export const charge = () => refund();",
        "styles/theme.css": ".a { color: red; }",
    }
    graph = build_dependency_graph(contents)

    payment = analyze_impact(["app/checkout/payment.tsx"], graph, contents)
    style = analyze_impact(["styles/theme.css"], graph, contents)

    assert payment.risk_score > style.risk_score
    assert "payments" in payment.concerns


def test_high_risk_change_is_banded_and_summarised():
    contents = {"backend/app/db/models.py": "class Invoice: stripe_subscription_id = None"}
    graph = build_dependency_graph(contents)

    analysis = analyze_impact(["backend/app/db/models.py"], graph, contents)

    assert analysis.risk_band in {"medium", "high"}
    assert "regression risk" in analysis.summary.lower()
    assert str(analysis.counts["changed"]) in analysis.summary


def test_empty_change_set_produces_zero_risk_and_says_so():
    analysis = analyze_impact([], build_dependency_graph({}), {})

    assert analysis.risk_score == 0
    assert analysis.impacted == []
    assert "no source changes" in analysis.summary.lower()


def test_analysis_without_file_contents_still_classifies_by_path():
    """Contents are optional; path signals must still work."""
    graph = build_dependency_graph({})
    analysis = analyze_impact(["app/api/payments/route.ts"], graph)

    item = analysis.impacted[0]
    assert item.kind == "api"
    assert "payments" in analysis.concerns


def test_every_impacted_file_carries_a_reason():
    contents = {"a.ts": 'import "./b";', "b.ts": "export const b = 1;"}
    graph = build_dependency_graph(contents)

    analysis = analyze_impact(["b.ts"], graph, contents)

    assert analysis.impacted, "expected at least one impacted file"
    for item in analysis.impacted:
        assert item.reasons, f"{item.path} was reported with no supporting reason"


def test_serialised_output_is_json_ready():
    contents = {"a.ts": 'import "./b";', "b.ts": "export const b = 1;"}
    analysis = analyze_impact(["b.ts"], build_dependency_graph(contents), contents)
    payload = analysis.to_dict()

    assert set(payload) >= {"changed_files", "impacted", "concerns", "risk_score", "risk_band", "summary"}
    assert payload["impacted"][0]["path"]
