from datetime import datetime, timezone
from uuid import uuid4

from app.api.routes import pull_request_sort_key
from app.models.schemas import GitHubPullRequestRead


REPOSITORY_ID = uuid4()


def build_pull_request(
    number: int,
    *,
    updated_at: datetime | None = None,
    created_at: datetime | None = None,
) -> GitHubPullRequestRead:
    return GitHubPullRequestRead(
        repository_id=REPOSITORY_ID,
        repository_url="https://github.com/acme/checkout",
        number=number,
        title=f"Pull request {number}",
        url=f"https://github.com/acme/checkout/pull/{number}",
        state="open",
        draft=False,
        updated_at=updated_at,
        created_at=created_at,
    )


def order(pull_requests: list[GitHubPullRequestRead]) -> list[int]:
    """Mirrors how the endpoint sorts: newest first."""
    return [item.number for item in sorted(pull_requests, key=pull_request_sort_key, reverse=True)]


def aware(day: int) -> datetime:
    return datetime(2024, 5, day, 12, 0, tzinfo=timezone.utc)


def test_sorts_newest_first_by_updated_at():
    assert order([
        build_pull_request(1, updated_at=aware(1)),
        build_pull_request(3, updated_at=aware(3)),
        build_pull_request(2, updated_at=aware(2)),
    ]) == [3, 2, 1]


def test_falls_back_to_created_at_when_updated_at_is_missing():
    assert order([
        build_pull_request(1, created_at=aware(1)),
        build_pull_request(2, updated_at=aware(9)),
    ]) == [2, 1]


def test_pull_request_without_any_timestamp_does_not_raise():
    """
    Regression: the sort key used to evaluate to `None` for such a pull request,
    raising TypeError and turning the whole listing into a 500 — one malformed
    PR took down every other repository's results.
    """
    undated = build_pull_request(7)

    assert pull_request_sort_key(undated) == float("-inf")
    assert order([undated]) == [7]


def test_undated_pull_requests_sort_last_without_hiding_the_rest():
    assert order([
        build_pull_request(1, updated_at=aware(1)),
        build_pull_request(99),
        build_pull_request(2, updated_at=aware(2)),
    ]) == [2, 1, 99]


def test_mixing_naive_and_aware_timestamps_does_not_raise():
    """
    Comparing offset-naive against offset-aware datetimes raises the same
    TypeError, so naive values are normalised to UTC rather than compared raw.
    """
    naive = datetime(2024, 5, 5, 12, 0)

    assert order([
        build_pull_request(1, updated_at=aware(1)),
        build_pull_request(2, updated_at=naive),
        build_pull_request(3, updated_at=aware(9)),
    ]) == [3, 2, 1]


def test_all_undated_pull_requests_are_returned():
    assert sorted(order([build_pull_request(4), build_pull_request(5)])) == [4, 5]
