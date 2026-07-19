from app.workers.qa_worker import playwright_counts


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
