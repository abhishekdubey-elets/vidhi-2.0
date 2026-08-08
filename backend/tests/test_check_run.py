"""
The check run and the formal review must never claim more than the run proved.

The rule these tests defend: a green check is a merge gate, so `success` is only
ever reported when tests actually ran and actually passed. Everything weaker —
no execution, a poor quality score — is `neutral`, which is visible without
gating.
"""

from __future__ import annotations

import asyncio
from types import SimpleNamespace

import pytest

from app.services.github_oauth import GitHubOAuthError, create_pull_request_review
from app.services.gitlab_oauth import COMMIT_STATUS_STATES, GitLabOAuthError, create_commit_status
from app.services.pr_review import (
    CHECK_TEXT_LIMIT,
    CHECK_TITLE_LIMIT,
    GITLAB_STATE_BY_CONCLUSION,
    STATUS_DESCRIPTION_LIMIT,
    check_run_conclusion,
    check_run_title,
    commit_status_state,
    compose_check_run_output,
    review_event,
)
from app.workers.qa_worker import gitlab_project_id

PASSING = {"executed": True, "total_tests": 4, "passed_tests": 4, "failed_tests": 0, "scope": "targeted", "sandbox": "docker"}
FAILING = {"executed": True, "total_tests": 4, "passed_tests": 3, "failed_tests": 1, "scope": "targeted", "sandbox": "docker"}
NOT_RUN = {"executed": False, "reason": "no test files detected"}

GOOD = {"score": 88, "band": "good", "summary": "Quality 88/100 (good) — 4/4 tests passed."}
POOR = {"score": 31, "band": "poor", "summary": "Quality 31/100 (poor) — high change risk."}


# --- Conclusions ----------------------------------------------------------


def test_passing_run_with_healthy_quality_is_success():
    assert check_run_conclusion(execution_result=PASSING, quality=GOOD) == "success"


def test_any_failing_test_is_a_failure():
    assert check_run_conclusion(execution_result=FAILING, quality=GOOD) == "failure"


def test_unexecuted_run_is_neutral_never_success():
    # The important one: a check that verified nothing must not read as a pass,
    # or branch protection would treat it as a satisfied gate.
    assert check_run_conclusion(execution_result=NOT_RUN, quality=GOOD) == "neutral"


def test_clean_run_with_poor_quality_is_neutral():
    assert check_run_conclusion(execution_result=PASSING, quality=POOR) == "neutral"


def test_missing_inputs_do_not_produce_success():
    assert check_run_conclusion(execution_result=None, quality=None) == "neutral"
    assert check_run_conclusion(execution_result={}, quality={}) == "neutral"


def test_unparseable_report_with_zero_tests_is_neutral():
    # An unreadable Playwright report degrades to zero counts while still
    # reporting `executed`. That must not become a green merge gate.
    unreadable = {"executed": True, "total_tests": 0, "passed_tests": 0, "failed_tests": 0}
    assert check_run_conclusion(execution_result=unreadable, quality=GOOD) == "neutral"


def test_non_integer_counts_are_not_coerced_into_a_pass():
    malformed = {"executed": True, "total_tests": None, "passed_tests": "4", "failed_tests": None}
    assert check_run_conclusion(execution_result=malformed, quality=GOOD) == "neutral"
    # ...and a real failure count still dominates.
    assert check_run_conclusion(execution_result={**malformed, "failed_tests": 2}, quality=GOOD) == "failure"


def test_runner_exit_failure_is_a_failure_even_with_no_failed_count():
    # The Playwright process exited non-zero but reported nothing usable.
    crashed = {"executed": True, "status": "failed", "total_tests": 0, "passed_tests": 0, "failed_tests": 0}
    assert check_run_conclusion(execution_result=crashed, quality=GOOD) == "failure"


# --- Review event ---------------------------------------------------------


def test_failing_tests_request_changes():
    assert review_event(execution_result=FAILING, quality=GOOD) == "REQUEST_CHANGES"


def test_everything_else_is_a_plain_comment():
    assert review_event(execution_result=PASSING, quality=GOOD) == "COMMENT"
    assert review_event(execution_result=NOT_RUN, quality=GOOD) == "COMMENT"
    assert review_event(execution_result=PASSING, quality=POOR) == "COMMENT"


def test_approve_is_never_emitted():
    # An automated approval could satisfy a required-approvals rule, standing in
    # for the human review that rule exists to force.
    for execution_result in (PASSING, FAILING, NOT_RUN):
        for quality in (GOOD, POOR, {}):
            assert review_event(execution_result=execution_result, quality=quality) != "APPROVE"


def test_review_api_refuses_to_submit_an_approval():
    # Rejected before any HTTP call, so this needs no network stub.
    #
    # Driven on a scoped loop rather than asyncio.run(): run() sets the process's
    # current event loop to None when it exits, and test_job_queue.py calls
    # asyncio.get_event_loop() at module import time. This file sorts before that
    # one, so asyncio.run() here would break its collection.
    loop = asyncio.new_event_loop()
    try:
        with pytest.raises(GitHubOAuthError, match="COMMENT or REQUEST_CHANGES"):
            loop.run_until_complete(create_pull_request_review("token", "acme/app", 7, "body", "APPROVE"))
    finally:
        loop.close()


# --- Titles and output ----------------------------------------------------


def test_title_states_the_counts_and_score():
    assert check_run_title(execution_result=FAILING, quality=GOOD) == "1 of 4 tests failing · quality 88/100"
    assert check_run_title(execution_result=PASSING, quality=GOOD) == "4 of 4 tests passed · quality 88/100"


def test_title_names_the_reason_when_nothing_ran():
    title = check_run_title(execution_result=NOT_RUN, quality=None)
    assert "not executed" in title and "no test files detected" in title


def test_title_is_truncated_to_githubs_limit():
    long_reason = {"executed": False, "reason": "x" * 500}
    assert len(check_run_title(execution_result=long_reason, quality=GOOD)) <= CHECK_TITLE_LIMIT


def test_output_summary_reports_real_counts_and_carries_the_review():
    output = compose_check_run_output(
        branch="feature/x", execution_result=FAILING, quality=GOOD, review_body="## full review body"
    )
    assert output["summary"].startswith("Branch `feature/x`.")
    assert "3/4 passed, 1 failed" in output["summary"]
    assert "sandbox `docker`" in output["summary"]
    assert output["text"] == "## full review body"


def test_output_says_plainly_when_nothing_ran():
    output = compose_check_run_output(
        branch="main", execution_result=NOT_RUN, quality=GOOD, review_body="body"
    )
    assert "No tests were executed" in output["summary"]
    assert "no test files detected" in output["summary"]


def test_output_text_is_truncated_to_githubs_limit():
    output = compose_check_run_output(
        branch="main", execution_result=PASSING, quality=GOOD, review_body="y" * (CHECK_TEXT_LIMIT + 5_000)
    )
    assert len(output["text"]) == CHECK_TEXT_LIMIT


# --- GitLab commit statuses -----------------------------------------------


def test_gitlab_state_mirrors_the_github_verdict():
    assert commit_status_state(execution_result=PASSING, quality=GOOD) == "success"
    assert commit_status_state(execution_result=FAILING, quality=GOOD) == "failed"


def test_gitlab_unverified_run_is_not_reported_as_success():
    # GitLab has no `neutral`, but "nothing was verified" must still never be
    # published as a pass.
    for execution_result, quality in ((NOT_RUN, GOOD), (PASSING, POOR)):
        state = commit_status_state(execution_result=execution_result, quality=quality)
        assert state != "success"
        assert state == "canceled"


def test_every_mapped_state_is_one_gitlab_accepts():
    # Guards against the mapping drifting onto a state the API would reject.
    assert set(GITLAB_STATE_BY_CONCLUSION.values()) <= COMMIT_STATUS_STATES


def test_mapping_covers_every_conclusion_the_verdict_can_produce():
    produced = {
        check_run_conclusion(execution_result=execution_result, quality=quality)
        for execution_result in (PASSING, FAILING, NOT_RUN, {}, None)
        for quality in (GOOD, POOR, {}, None)
    }
    assert produced <= set(GITLAB_STATE_BY_CONCLUSION)


def test_commit_status_api_rejects_a_state_gitlab_does_not_accept():
    loop = asyncio.new_event_loop()
    try:
        with pytest.raises(GitLabOAuthError, match="state must be one of"):
            loop.run_until_complete(
                create_commit_status(
                    "token", 7, "abc123", state="neutral", name="QAutoAI", description="d"
                )
            )
    finally:
        loop.close()


def test_status_description_fits_gitlabs_limit():
    description = check_run_title(execution_result={"executed": False, "reason": "x" * 500}, quality=GOOD)
    assert len(description) <= STATUS_DESCRIPTION_LIMIT


# --- GitLab project resolution --------------------------------------------


def test_project_id_is_read_from_a_push_payload():
    # The case review_reference cannot serve: a push carries no merge request.
    delivery = SimpleNamespace(provider="gitlab", payload={"project": {"id": 42}, "checkout_sha": "abc"})
    assert gitlab_project_id(delivery) == 42


def test_project_id_is_read_from_a_merge_request_payload():
    delivery = SimpleNamespace(
        provider="gitlab",
        payload={"project": {"id": 9}, "object_attributes": {"iid": 3, "source_branch": "feature/x"}},
    )
    assert gitlab_project_id(delivery) == 9


def test_missing_or_malformed_project_id_is_none_not_a_guess():
    for payload in ({}, {"project": {}}, {"project": {"id": "42"}}, {"project": None}):
        assert gitlab_project_id(SimpleNamespace(provider="gitlab", payload=payload)) is None
