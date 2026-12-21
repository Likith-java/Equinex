"""Cleaning layer: schema, sorting, de-dup, minimum-row gating."""

from __future__ import annotations

import pandas as pd
import pytest

from config.config import CANONICAL_COLUMNS, Settings
from preprocessing.cleaning import clean_ohlcv
from tests.data.conftest import make_frame


@pytest.fixture
def settings() -> Settings:
    return Settings()


def test_cleaning_removes_duplicate_dates(settings: Settings) -> None:
    frame = make_frame(n=30)
    dup = frame.copy()
    dup = pd.concat([dup, dup.iloc[-1:]], ignore_index=True)
    cleaned, report = clean_ohlcv(dup, "T.NS", settings)
    assert cleaned["Date"].is_unique
    assert report.dropped_duplicate_dates >= 1


def test_cleaning_sorts_by_date(settings: Settings) -> None:
    frame = make_frame(n=30).sample(frac=1.0, random_state=7)
    cleaned, _ = clean_ohlcv(frame, "T.NS", settings)
    assert cleaned["Date"].is_monotonic_increasing


def test_cleaning_enforces_schema(settings: Settings) -> None:
    frame = make_frame(n=30).drop(columns=["Volume"])
    with pytest.raises(ValueError, match="missing canonical columns"):
        clean_ohlcv(frame, "T.NS", settings)


def test_cleaning_gates_on_min_required_rows(settings: Settings) -> None:
    frame = make_frame(n=8)
    gate_on = Settings(**{**settings.__dict__, "strict_min_history": True})
    with pytest.raises(ValueError, match="too few rows"):
        clean_ohlcv(frame, "T.NS", gate_on)


def test_cleaning_warns_below_min_when_not_strict(settings: Settings) -> None:
    frame = make_frame(n=8)
    cleaned, report = clean_ohlcv(frame, "T.NS", settings)  # strict off -> warn
    assert len(cleaned) == 8 and report.rows_out == 8


def test_canonical_columns_are_expected() -> None:
    assert "Date" in CANONICAL_COLUMNS
    assert {"Open", "High", "Low", "Close", "Volume"}.issubset(set(CANONICAL_COLUMNS))