"""Validation-layer unit tests (Phases 9 & 21, tests 1-7).

All fixtures are synthetic — no network, no real market data.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from config.config import Settings
from data.validation import (
    STATUS_FAILED,
    STATUS_SUCCESS,
    STATUS_WARNING,
    resolve_duplicate_dates,
    validate_frame,
)
from tests.data.conftest import make_frame


def test_1_valid_ohlc_row_passes(settings: Settings) -> None:
    """A correctly ordered row must not be flagged."""
    frame = make_frame(n=20)
    clean, result = validate_frame(frame, settings, "OK.NS", "Ok Corp")

    assert result.status == STATUS_SUCCESS
    assert result.invalid_ohlc_rows == 0
    assert result.invalid_numeric_rows == 0
    assert result.missing_rows == 0
    assert result.duplicate_rows == 0
    assert result.rows == 20
    assert len(clean) == 20
    # stock identity preserved
    assert result.symbol == "OK.NS"
    assert result.company_name == "Ok Corp"


def test_2_invalid_ohlc_row_is_detected(settings: Settings) -> None:
    """High below Close, or Low above Open, must be flagged — not fixed."""
    frame = make_frame(n=10)
    frame.loc[3, "High"] = frame.loc[3, "Close"] - 10.0  # High < Close
    frame.loc[5, "Low"] = frame.loc[5, "Open"] + 10.0  # Low > Open

    _, result = validate_frame(frame, settings, "BAD.NS")

    assert result.invalid_ohlc_rows == 2
    assert result.status == STATUS_WARNING
    # violations are reported, never silently dropped
    assert result.rows == 10
    assert "invalid_ohlc_rows=2" in result.error_message


def test_3_duplicate_date_detection(settings: Settings) -> None:
    """Duplicates are detected, counted, and resolved deterministically (keep last)."""
    frame = make_frame(n=10)
    dup = frame.iloc[[4]].copy()
    dup["Close"] = 999.0
    frame = pd.concat([frame, dup], ignore_index=True)

    clean, result = validate_frame(frame, settings, "DUP.NS")

    assert result.duplicate_rows == 1
    assert result.rows == 10  # one row removed, none fabricated
    assert clean["Date"].is_unique
    assert clean["Date"].is_monotonic_increasing
    # keep-last rule: the later duplicate wins
    assert float(clean.loc[clean["Date"] == dup["Date"].iloc[0], "Close"].iloc[0]) == 999.0
    assert result.status == STATUS_WARNING


def test_4_missing_values_are_detected(settings: Settings) -> None:
    """NaNs are counted per column and per row, and never forward-filled."""
    frame = make_frame(n=50)
    frame.loc[10, "Open"] = np.nan
    frame.loc[11, "Volume"] = np.nan
    frame.loc[12:14, "Close"] = np.nan

    clean, result = validate_frame(frame, settings, "NaN.NS")

    assert result.missing_rows == 5  # rows 10, 11, 12, 13, 14
    assert result.missing_percentage["Open"] == pytest.approx(2.0)
    assert result.missing_percentage["Close"] == pytest.approx(6.0)
    assert result.status == STATUS_WARNING
    # raw values are preserved exactly as downloaded (no fill)
    assert clean["Open"].isna().sum() == 1
    assert clean.loc[12, "Close"] != clean.loc[12, "Close"]  # still NaN


def test_5_non_numeric_values_are_detected(settings: Settings) -> None:
    """Unparseable text in a price column is flagged as invalid numeric."""
    frame = make_frame(n=30)
    frame["Open"] = frame["Open"].astype(object)
    frame.loc[7, "Open"] = "not-a-number"
    frame.loc[8, "High"] = np.inf

    _, result = validate_frame(frame, settings, "TXT.NS")

    assert result.invalid_numeric_rows >= 2
    assert result.status == STATUS_WARNING
    assert result.rows == 30  # suspicious rows are reported, not deleted


def test_6_negative_prices_are_detected(settings: Settings) -> None:
    """Negative prices are impossible for equities and must be flagged."""
    frame = make_frame(n=30)
    frame.loc[3, "Low"] = -5.0
    frame.loc[4, "Close"] = -1.0

    _, result = validate_frame(frame, settings, "NEG.NS")

    assert result.negative_price_rows == 2
    assert "negative_price_rows=2" in result.error_message
    assert result.status == STATUS_WARNING


def test_7_minimum_history_validation(settings: Settings) -> None:
    """Stocks below MIN_REQUIRED_ROWS become WARNING (or FAILED when strict)."""
    short = make_frame(n=5)

    _, result = validate_frame(short, settings, "SHORT.NS")
    assert result.status == STATUS_WARNING
    assert "MIN_REQUIRED_ROWS" in result.error_message

    strict = Settings(
        min_required_rows=settings.min_required_rows,
        strict_min_history=True,
    )
    _, strict_result = validate_frame(short, strict, "SHORT.NS")
    assert strict_result.status == STATUS_FAILED
    assert not strict_result.is_usable

    # A long-enough series passes both gates.
    _, ok = validate_frame(make_frame(n=25), strict, "LONG.NS")
    assert ok.status == STATUS_SUCCESS


def test_unsorted_dates_are_sorted(settings: Settings) -> None:
    """Out-of-order input is detected, reported, and returned in order."""
    frame = make_frame(n=20).iloc[::-1].reset_index(drop=True)

    clean, result = validate_frame(frame, settings, "REV.NS")

    assert clean["Date"].is_monotonic_increasing
    assert result.unsorted_date_rows > 0
    assert result.status in (STATUS_WARNING, STATUS_SUCCESS)


def test_resolve_duplicate_dates_is_deterministic() -> None:
    """Same input always yields the same output (reproducibility)."""
    frame = make_frame(n=5)
    frame = pd.concat([frame, frame.iloc[[2]]], ignore_index=True)

    first, dropped = resolve_duplicate_dates(frame)
    second, dropped_again = resolve_duplicate_dates(frame)

    assert dropped == dropped_again == 1
    pd.testing.assert_frame_equal(first, second)


def test_missing_canonical_columns_raise(settings: Settings) -> None:
    """Schema violations are loud errors, not silent downstream breakage."""
    frame = make_frame(n=10).drop(columns=["Volume"])
    with pytest.raises(ValueError, match="missing required columns"):
        validate_frame(frame, settings, "NOSchema.NS")


def test_report_row_contains_required_fields(settings: Settings) -> None:
    """The CSV report schema stays stable for downstream consumers."""
    _, result = validate_frame(make_frame(n=20), settings, "REP.NS", "Rep Corp")
    row = result.to_report_row()
    for key in (
        "symbol",
        "company_name",
        "rows",
        "start_date",
        "end_date",
        "missing_rows",
        "duplicate_rows",
        "invalid_ohlc_rows",
        "invalid_numeric_rows",
        "status",
        "error_message",
    ):
        assert key in row
    assert row["symbol"] == "REP.NS"
