"""Diagnostics aggregation — the overall status is the worst check."""

from __future__ import annotations

from app.services.diagnostics import Check, _overall


def _c(status):
    return Check(key="k", label="L", status=status, detail="")


def test_all_ok_is_ok():
    assert _overall([_c("ok"), _c("ok")]) == "ok"


def test_worst_status_wins():
    assert _overall([_c("ok"), _c("warn"), _c("ok")]) == "warn"
    assert _overall([_c("ok"), _c("warn"), _c("error")]) == "error"


def test_error_outranks_warn_and_unknown():
    assert _overall([_c("warn"), _c("unknown"), _c("error")]) == "error"


def test_unknown_does_not_beat_warn():
    assert _overall([_c("ok"), _c("unknown")]) == "unknown"
    assert _overall([_c("warn"), _c("unknown")]) == "warn"


def test_empty_is_ok():
    assert _overall([]) == "ok"
