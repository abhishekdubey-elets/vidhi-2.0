from types import SimpleNamespace

from app.workers.qa_worker import (
    _base_ref,
    changed_files_from_payload,
    playwright_counts,
    read_source_contents,
)


def _delivery(provider: str, payload: dict) -> SimpleNamespace:
    # The parsing helpers only touch `.provider` and `.payload`, so a namespace
    # stands in for the ORM row without needing a database.
    return SimpleNamespace(provider=provider, payload=payload)


def test_playwright_counts_uses_actual_report_statuses():
    report = {
        "suites": [
            {
                "specs": [
                    {"tests": [{"results": [{"status": "passed"}]}]},
                    {"tests": [{"results": [{"status": "failed"}]}]},
                    {"tests": [{"results": []}]},
                ]
            }
        ]
    }

    assert playwright_counts(report) == (3, 1, 1, 1)


def test_github_push_yields_changed_files_and_head_sha():
    delivery = _delivery(
        "github",
        {
            "after": "abc123",
            "commits": [
                {"added": ["a.ts"], "modified": ["b.ts"], "removed": []},
                {"modified": ["b.ts", "c.py"]},
            ],
            "head_commit": {"added": ["d.tsx"]},
        },
    )
    files, sha = changed_files_from_payload(delivery)
    assert files == ["a.ts", "b.ts", "c.py", "d.tsx"]  # deduped and sorted
    assert sha == "abc123"


def test_gitlab_push_reads_commits_and_checkout_sha():
    delivery = _delivery(
        "gitlab",
        {
            "checkout_sha": "def456",
            "commits": [{"added": ["x/y.js"], "modified": [], "removed": ["old.js"]}],
        },
    )
    files, sha = changed_files_from_payload(delivery)
    assert files == ["old.js", "x/y.js"]
    assert sha == "def456"


def test_pull_request_payload_has_no_file_list_but_carries_head_sha():
    # A PR webhook does not enumerate files; the caller falls back to a git diff.
    delivery = _delivery(
        "github",
        {"pull_request": {"head": {"sha": "prsha"}, "base": {"ref": "main"}}, "number": 7},
    )
    files, sha = changed_files_from_payload(delivery)
    assert files == []
    assert sha == "prsha"


def test_base_ref_reads_pr_and_mr_targets():
    github = _delivery("github", {"pull_request": {"base": {"ref": "release/2"}}})
    gitlab = _delivery("gitlab", {"object_attributes": {"target_branch": "develop"}})
    assert _base_ref(github) == "release/2"
    assert _base_ref(gitlab) == "develop"
    assert _base_ref(_delivery("github", {})) is None


def test_read_source_contents_skips_vendor_dirs_and_non_source(tmp_path):
    (tmp_path / "app").mkdir()
    (tmp_path / "app" / "page.tsx").write_text("export default () => null;", encoding="utf-8")
    (tmp_path / "readme.md").write_text("# not source", encoding="utf-8")
    vendor = tmp_path / "node_modules" / "pkg"
    vendor.mkdir(parents=True)
    (vendor / "index.js").write_text("module.exports = 1;", encoding="utf-8")

    contents = read_source_contents(tmp_path)
    assert "app/page.tsx" in contents
    assert "readme.md" not in contents  # not a source extension
    assert not any("node_modules" in path for path in contents)  # vendor excluded
