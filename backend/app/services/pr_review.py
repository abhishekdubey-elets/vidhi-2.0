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

#: Displayed as the check's name on the pull request's status bar. Stable,
#: because GitHub keys a required-status-check rule on this exact string.
CHECK_RUN_NAME = "QAutoAI"

# GitHub caps check-run output fields. Exceeding them is a 422, so the composer
# truncates rather than letting a large repository's review fail the publish.
CHECK_TITLE_LIMIT = 255
CHECK_TEXT_LIMIT = 65_535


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


# --- Check run and formal review verdicts ---------------------------------
#
# Kept pure and separate from the HTTP calls so the rules below can be asserted
# directly in tests. The guiding constraint is the same one the review body
# follows: never claim more than the run actually established. In particular a
# run that executed no tests is `neutral`, never `success` — a green check that
# nothing verified is worse than no check at all, because branch protection
# would treat it as a passing gate.


def _execution_counts(execution_result: dict) -> tuple[bool, int, int, int]:
    """(executed, total, passed, failed) coerced to ints."""

    def count(key: str) -> int:
        value = execution_result.get(key, 0)
        return value if isinstance(value, int) else 0

    return bool(execution_result.get("executed")), count("total_tests"), count("passed_tests"), count("failed_tests")


def check_run_conclusion(*, execution_result: dict | None, quality: dict | None) -> str:
    """
    Map a run onto a GitHub check-run conclusion.

    * `failure` — tests ran and at least one failed, or the runner itself exited
      non-zero. The only unambiguous "this change is broken" signal available.
    * `neutral` — nothing was verified (no run, or a run that reported no tests),
      or the run was clean but the quality score is poor. Visible on the PR
      without gating the merge, which suits a verdict resting on weak evidence.
    * `success` — tests ran, at least one test reported, none failed, and quality
      is not poor.

    The `total == 0` case matters more than it looks: an unparseable Playwright
    report degrades to zero counts while still reporting `executed`, so without
    that guard a run whose results could not be read would publish a green check
    and satisfy branch protection having proved nothing.
    """
    execution_result = execution_result or {}
    quality = quality or {}
    executed, total, _passed, failed = _execution_counts(execution_result)

    if not executed:
        return "neutral"
    if failed > 0 or str(execution_result.get("status") or "") == "failed":
        return "failure"
    if total <= 0:
        return "neutral"
    if str(quality.get("band") or "") == "poor":
        return "neutral"
    return "success"


def review_event(*, execution_result: dict | None, quality: dict | None) -> str:
    """
    The `event` for a formal pull-request review.

    Only ever `REQUEST_CHANGES` or `COMMENT`. QAutoAI deliberately never submits
    `APPROVE`: an approval from an automated reviewer can satisfy a repository's
    required-approvals rule, which would let the bot's own opinion stand in for
    the human review the rule exists to force.
    """
    if check_run_conclusion(execution_result=execution_result, quality=quality) == "failure":
        return "REQUEST_CHANGES"
    return "COMMENT"


#: GitLab commit statuses have no `neutral`. Its accepted states are pending,
#: running, success, failed and canceled — so a verdict that verified nothing has
#: no exact home. `canceled` is used rather than:
#:
#: * `success`, which would claim a pass the run never established — the same
#:   dishonesty `check_run_conclusion` exists to prevent; or
#: * `failed`, which reads as "this change is broken" and would be wrong about a
#:   change whose tests simply never ran.
#:
#: `canceled` reads as "no verdict", which is what actually happened. Note that a
#: project with "Pipelines must succeed" enabled treats any non-success state as
#: blocking, so unlike GitHub's neutral this can gate a merge. The description
#: always states the real reason.
GITLAB_STATE_BY_CONCLUSION = {"success": "success", "failure": "failed", "neutral": "canceled"}

#: GitLab truncates a commit status description at 255 characters.
STATUS_DESCRIPTION_LIMIT = 255


def commit_status_state(*, execution_result: dict | None, quality: dict | None) -> str:
    """The GitLab commit-status state for a run, via the same verdict as GitHub."""
    conclusion = check_run_conclusion(execution_result=execution_result, quality=quality)
    return GITLAB_STATE_BY_CONCLUSION[conclusion]


def check_run_title(*, execution_result: dict | None, quality: dict | None) -> str:
    """One-line verdict shown next to the check on the pull request."""
    execution_result = execution_result or {}
    quality = quality or {}
    executed, total, passed, failed = _execution_counts(execution_result)

    if not executed:
        reason = str(execution_result.get("reason") or "no test files detected")
        title = f"Tests not executed — {reason}"
    elif failed > 0:
        title = f"{failed} of {total} test{'s' if total != 1 else ''} failing"
    else:
        title = f"{passed} of {total} test{'s' if total != 1 else ''} passed"

    score = quality.get("score")
    if score is not None:
        title += f" · quality {score}/100"
    return title[:CHECK_TITLE_LIMIT]


def compose_check_run_output(
    *,
    branch: str,
    execution_result: dict | None,
    quality: dict | None,
    review_body: str,
) -> dict[str, str]:
    """
    The check run's `output` block.

    `text` reuses the review body verbatim so the check and the PR review cannot
    drift apart — they are two surfaces onto one set of results.
    """
    execution_result = execution_result or {}
    quality = quality or {}
    executed, total, passed, failed = _execution_counts(execution_result)

    summary_parts = [f"Branch `{branch}`."]
    if executed:
        scope = _humanize(execution_result.get("scope", "full"))
        summary_parts.append(
            f"{passed}/{total} passed, {failed} failed ({scope} run, "
            f"sandbox `{execution_result.get('sandbox', 'unknown')}`)."
        )
    else:
        summary_parts.append(
            f"No tests were executed — {execution_result.get('reason', 'no test files detected')}."
        )
    if quality.get("summary"):
        summary_parts.append(str(quality["summary"]))

    return {
        "title": check_run_title(execution_result=execution_result, quality=quality),
        "summary": " ".join(summary_parts),
        "text": review_body[:CHECK_TEXT_LIMIT],
    }
