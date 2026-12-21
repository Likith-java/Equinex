"""Sequence-building contracts: window shapes, per-stock isolation, folds."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from config.config import Settings
from preprocessing.labels import CLASS_TO_INDEX
from preprocessing.sequences import (
    build_sequences,
    build_split_sequences,
    combine,
    dataset_sizes,
    split_frame_by_ratio,
)


@pytest.fixture
def settings() -> Settings:
    return Settings(window_size=5, prediction_horizon=2, batch_size=8, epochs=2)


def _labelled_frame(symbol: str, n: int) -> pd.DataFrame:
    dates = pd.bdate_range("2024-01-01", periods=n)
    close = pd.Series(np.linspace(100.0, 100.0 + n, n), index=dates)
    df = pd.DataFrame({"Date": dates, "Close": close.values})
    df["f1"] = df["Close"].pct_change()
    df["f2"] = df["Close"].rolling(2).mean()
    df["label"] = (np.arange(n) % 3).astype("float64")
    df.loc[df.index[-3:], "label"] = np.nan  # trailing bars, no truth
    return df


def test_split_frame_by_ratio_tiles_series() -> None:
    df = pd.DataFrame({"v": np.arange(100)})
    tr, va, te = split_frame_by_ratio(df, 0.7, 0.15, 0.15)
    assert len(tr) + len(va) + len(te) == len(df)
    assert (tr["v"].max() < va["v"].min()) and (va["v"].max() < te["v"].min())


def test_build_sequences_shapes_and_meta(settings: Settings) -> None:
    df = _labelled_frame("TICK.NS", n=120)
    out = build_sequences(df, "TICK.NS", settings.window_size, ["f1", "f2"])
    assert out.X.shape[1:] == (settings.window_size, 2)
    assert out.X.shape[0] == out.y.shape[0] == len(out.meta)
    assert len(out.X) > 0
    for m in out.meta:
        assert m["symbol"] == "TICK.NS"
        assert m["window_start_date"] <= m["window_end_date"]
    assert out.y.dtype == np.int64 and out.X.dtype == np.float32


def test_build_sequences_empty_input(settings: Settings) -> None:
    out = build_sequences(pd.DataFrame(columns=["Date", "f1", "f2", "label"]), "E.NS",
                          settings.window_size, ["f1", "f2"])
    assert out.X.shape == (0, settings.window_size, 2)
    assert out.n_samples == 0


def test_build_sequences_missing_columns(settings: Settings) -> None:
    with pytest.raises(ValueError, match="missing columns"):
        build_sequences(_labelled_frame("X.NS", 30), "X.NS", settings.window_size, ["f1", "nope"])


def test_per_stock_combine_preserves_identity() -> None:
    a = _labelled_frame("AA.NS", 80)
    b = _labelled_frame("BB.NS", 80)
    base = Settings(window_size=5, prediction_horizon=2)
    folds_a = build_split_sequences(a, "AA.NS", base, feature_columns=["f1", "f2"])
    folds_b = build_split_sequences(b, "BB.NS", base, feature_columns=["f1", "f2"])
    merged = combine([folds_a, folds_b])

    assert set(merged) == {"train", "validation", "test"}
    total = sum(f.n_samples for f in folds_a.values()) + sum(f.n_samples for f in folds_b.values())
    assert sum(f.n_samples for f in merged.values()) == total
    symbols = {m["symbol"] for fold in merged.values() for m in fold.meta}
    assert symbols == {"AA.NS", "BB.NS"}


def test_all_windows_inside_own_fold_dates() -> None:
    df = _labelled_frame("CC.NS", 200)
    folds = build_split_sequences(df, "CC.NS", Settings(window_size=5, prediction_horizon=3),
                                  feature_columns=["f1", "f2"])
    tr, va, te = split_frame_by_ratio(df, 0.7, 0.15, 0.15)
    spans = {
        "train": (tr["Date"].min().strftime("%Y-%m-%d"), tr["Date"].max().strftime("%Y-%m-%d")),
        "validation": (va["Date"].min().strftime("%Y-%m-%d"), va["Date"].max().strftime("%Y-%m-%d")),
        "test": (te["Date"].min().strftime("%Y-%m-%d"), te["Date"].max().strftime("%Y-%m-%d")),
    }
    for fold, data in folds.items():
        lo, hi = spans[fold]
        for m in data.meta:
            assert lo <= m["window_start_date"] <= m["window_end_date"] <= hi


def test_build_split_sequences_uses_class_labels(settings: Settings) -> None:
    df = _labelled_frame("DD.NS", 100)
    folds = build_split_sequences(df, "DD.NS", settings, feature_columns=["f1", "f2"])
    nonempty = [folds[f].y for f in folds if folds[f].n_samples]
    assert nonempty
    union = np.unique(np.concatenate(nonempty))
    assert set(union.tolist()) <= set(CLASS_TO_INDEX.values())


def test_dataset_sizes_reports_folds() -> None:
    a = _labelled_frame("AA.NS", 60)
    b = _labelled_frame("BB.NS", 60)
    base = Settings(window_size=4, prediction_horizon=1)
    folds = [build_split_sequences(x, sym, base, feature_columns=["f1", "f2"])
             for x, sym in [(a, "AA.NS"), (b, "BB.NS")]]
    sizes = dataset_sizes(folds)
    assert set(sizes) == {"train", "validation", "test"}
    for fold in sizes.values():
        assert {"symbols", "samples"} <= set(fold)