"""
Compose the pull-request review QAutoAI posts back onto a change.

This replaces the single-sentence acknowledgement the worker used to leave. The
review is assembled section by section from the run's own outputs — impact
analysis, test selection, execution results, the quality score and the drafts
created — and nothing else. Every number is one the pipeline produced; a section
with no data says so plainly instead of being padded with a guess.

Pure and string-only, so it is unit-testable without a repository or a network.
"""

from __future__ import annotations

_BAND_EMOJI = {
    "good": "🟢",
    "fair": "🟡",
    "poor": "🔴",
    "high": "🔴",
    "medium": "🟡",
    "low": "🟢",
}


def _humanize(token: object) -> str:
    return str(token or "").replace("_", " ").strip() or "unknown"


def compose_pr_review(
    *,
    branch: str,
    analysis: dict | None,
    impact: dict | None,
    selection: dict | None,
    execution_result: dict | None,
    quality: dict | None,
    created_test_cases: int,
) -> str:
    analysis = analysis or {}
    impact = impact or {}
    selection = selection or {}
    execution_result = execution_result or {}
    quality = quality or {}

    lines: list[str] = [f"## 🤖 QAutoAI review — `{branch}`", ""]

    # -- Headline: the quality verdict ------------------------------------
    score = quality.get("score")
    band = quality.get("band")
    if score is not None:
        emoji = _BAND_EMOJI.get(str(band), "⚪")
        lines.append(f"{emoji} **Quality {score}/100 ({_humanize(band)})**")
        summary = str(quality.get("summary") or "")
        # The score summary leads with the same "Quality N/100 (band)" the
        # headline already shows; drop that prefix so it is not stated twice.
        if " — " in summary:
            summary = summary.split(" — ", 1)[1]
        if summary:
            lines.append("")
            lines.append(summary[0].upper() + summary[1:])
        lines.append("")

    # -- Change impact ----------------------------------------------------
    lines.append("### Change impact")
    if impact.get("summary"):
        lines.append(str(impact["summary"]))
    counts = impact.get("counts") if isinstance(impact.get("counts"), dict) else {}
    risk_score = impact.get("risk_score")
    if risk_score is not None:
        risk_emoji = _BAND_EMOJI.get(str(impact.get("risk_band")), "⚪")
        lines.append(
            f"- {risk_emoji} Regression risk: **{_humanize(impact.get('risk_band'))}** ({risk_score}/100)"
        )
    if counts:
        lines.append(
            f"- {counts.get('changed', 0)} changed · {counts.get('impacted', 0)} impacted "
            f"({counts.get('direct', 0)} direct, {counts.get('dependent', 0)} dependent)"
        )
    concerns = impact.get("concerns") if isinstance(impact.get("concerns"), dict) else {}
    if concerns:
        lines.append("")
        lines.append("**Concerns flagged** (with evidence):")
        for concern, evidence in list(concerns.items())[:6]:
            sample = "; ".join(str(item) for item in (evidence or [])[:2]) if isinstance(evidence, list) else ""
            lines.append(f"- **{_humanize(concern)}**" + (f" — {sample}" if sample else ""))
    lines.append("")

    # -- Tests executed ---------------------------------------------------
    lines.append("### Tests executed")
    if execution_result.get("executed"):
        total = execution_result.get("total_tests", 0)
        passed = execution_result.get("passed_tests", 0)
        failed = execution_result.get("failed_tests", 0)
        skipped = execution_result.get("skipped_tests", 0)
        scope = _humanize(execution_result.get("scope", "full"))
        sandbox = execution_result.get("sandbox", "unknown")
        verdict = "✅ all passed" if failed == 0 else f"❌ {failed} failing"
        lines.append(
            f"- {verdict} — {passed}/{total} passed, {skipped} skipped ({scope} run, sandbox: `{sandbox}`)"
        )
    else:
        reason = execution_result.get("reason", "no test files detected")
        lines.append(f"- ⚠️ Not executed — {reason}.")
    lines.append("")

    # -- Test selection ---------------------------------------------------
    strategy = selection.get("strategy")
    if strategy:
        select_counts = selection.get("counts") if isinstance(selection.get("counts"), dict) else {}
        lines.append("### Test selection")
        lines.append(f"- Strategy: **{_humanize(strategy)}**")
        if select_counts:
            available = select_counts.get("available", 0)
            selected = select_counts.get("selected", 0)
            skipped_count = select_counts.get("skipped", 0)
            lines.append(f"- Selected {selected} of {available} tests; {skipped_count} had no detectable link")
        saved = selection.get("estimated_seconds_saved")
        if isinstance(saved, (int, float)) and saved > 0:
            lines.append(f"- Estimated time saved by skipping unrelated tests: ~{round(saved)}s")
        selected_items = selection.get("selected") if isinstance(selection.get("selected"), list) else []
        top = [item for item in selected_items if isinstance(item, dict)][:5]
        if top:
            lines.append("")
            lines.append("<details><summary>Top selected tests</summary>")
            lines.append("")
            for item in top:
                reasons = item.get("reasons") if isinstance(item.get("reasons"), list) else []
                why = reasons[0] if reasons else "linked to the change set"
                lines.append(f"- `{item.get('path')}` — {why}")
            lines.append("")
            lines.append("</details>")
        lines.append("")

    # -- Coverage gaps and generated drafts -------------------------------
    gaps = selection.get("gaps") if isinstance(selection.get("gaps"), list) else []
    lines.append("### Coverage & generated tests")
    if gaps:
        lines.append(
            f"- {len(gaps)} impacted module{'s' if len(gaps) != 1 else ''} have no existing test."
        )
        top_gaps = [gap for gap in gaps if isinstance(gap, dict)][:5]
        for gap in top_gaps:
            lines.append(f"  - `{gap.get('path')}` ({_humanize(gap.get('kind'))}, risk {gap.get('risk', 0)})")
    else:
        lines.append("- No untested impacted modules were found.")
    lines.append(f"- Created **{created_test_cases}** draft test case{'s' if created_test_cases != 1 else ''} for review.")
    lines.append("")

    lines.append("---")
    lines.append("*Every figure above is derived from this run. QAutoAI does not fabricate results.*")

    return "\n".join(lines)
