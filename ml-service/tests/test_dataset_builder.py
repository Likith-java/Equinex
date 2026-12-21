"""Leakage-safe chronological dataset builder tests.

Covers:
  * chronological (never shuffled) 70/15/15 split by position,
  * strict date separation  max(train) < min(val) < min(test),
  * train-only scaling fit (validation/test transformed with train stats),
  * target-as-feature rejection,
  * NaN-target / non-finite row drops,
  * metadata: date ranges, sample counts, class distributions, imbalance.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from preprocessing.dataset_builder import (
    DatasetSplit,
    _TrainOnlyScaler,
    build_dataset,
)
from tests.data.conftest import make_frame

# A deterministic close path so labels are known for horizon 1 with a 0.02 band.
CLOSE = [100.0, 101.0, 99.0, 102.0, 98.0, 105.0, 90.0, 110.0,
         100.0, 103.0, 97.0, 104.0, 99.0, 106.0, 92.0, 108.0]


def _labelled_frame(n: int = 40, seed_close: list[float] | None = None) -> pd.DataFrame:
    """Frame with Date, two causal features, and an integer 'target' column."""
    close = seed_close if seed_close is not None else list(
        np.linspace(100.0, 100.0 + n, n)
    )
    dates = pd.bdate_range("2021-01-04", periods=len(close))
    df = pd.DataFrame(
        {
            "Date": dates,
            "f1": np.arange(len(close), dtype=float) * 0.1,
            "f2": np.arange(len(close), dtype=float) * -0.05 + 10.0,
            "Close": close,
        }
    )
    df["target"] = (np.arange(len(close)) % 3).astype("float64")
    return df


def test_split_is_chronological_and_tiles_series() -> None:
    df = _labelled_frame(100)
    split = build_dataset(df, ["f1", "f2"], scale=False)

    n_train, n_val, n_test = len(split.y_train), len(split.y_val), len(split.y_test)
    assert n_train + n_val + n_test == 100
    # Row order preserved (no shuffle): train rows are the first rows of the sorted frame.
    assert np.all(split.y_train == df["target"].values[:n_train])
    assert np.all(split.y_val == df["target"].values[n_train:n_train + n_val])
    assert np.all(split.y_test == df["target"].values[n_train + n_val:])
    assert isinstance(split, DatasetSplit)


def test_strict_date_separation() -> None:
    df = _labelled_frame(60)
    split = build_dataset(df, ["f1", "f2"], scale=False)

    b = split.metadata["boundaries"]
    assert b["train_max_date"] < b["val_min_date"], b
    assert b["val_max_date"] < b["test_min_date"], b
    assert split.metadata["strict_date_ordering"] is True
    # Date ranges are non-empty and ordered.
    assert split.metadata["date_ranges"]["train"]["max"] == b["train_max_date"]
    assert split.metadata["date_ranges"]["validation"]["min"] == b["val_min_date"]
    assert split.metadata["date_ranges"]["validation"]["max"] == b["val_max_date"]
    assert split.metadata["date_ranges"]["test"]["min"] == b["test_min_date"]


def test_no_shuffle_preserves_input_order() -> None:
    # Unsorted input -> builder sorts; output folds reflect sorted order, not input order.
    df = _labelled_frame(50).iloc[np.random.RandomState(7).permutation(50)].reset_index(drop=True)
    split = build_dataset(df, ["f1", "f2"], scale=False)
    sorted_targets = df.sort_values("Date")["target"].values
    n_tr = len(split.y_train)
    assert np.all(split.y_train == sorted_targets[:n_tr])


def test_scaler_fit_on_train_only() -> None:
    df = _labelled_frame(80)
    split = build_dataset(df, ["f1", "f2"], scale=True)

    m = split.metadata["feature_stats"]
    # Recompute train mean/std directly from X_train (post-scale it's standardized,
    # so verify against the pre-scale train frame by re-deriving stats is not
    # possible from X_train alone; instead verify val/test were transformed with
    # train stats by checking standardization of train and that train stats are
    # stored).
    for col in ("f1", "f2"):
        assert col in m
        assert "mean" in m[col] and "std" in m[col]
        assert m[col]["std"] > 0

    # Train features are zero-mean, unit-std (after scaling).
    assert np.allclose(split.X_train.mean(axis=0), 0.0, atol=1e-6)
    assert np.allclose(split.X_train.std(axis=0), 1.0, atol=1e-6)


def test_train_only_scaler_direct() -> None:
    train = np.array([[0.0, 10.0], [2.0, 20.0], [4.0, 30.0]], dtype=float)
    val = np.array([[1.0, 15.0]], dtype=float)
    test = np.array([[3.0, 25.0], [5.0, 35.0]], dtype=float)

    scaler = _TrainOnlyScaler()
    scaler.fit(train)
    Xtr = scaler.transform(train)
    Xva = scaler.transform(val)
    Xte = scaler.transform(test)

    # Train standardized.
    assert np.allclose(Xtr.mean(axis=0), 0.0, atol=1e-9)
    assert np.allclose(Xtr.std(axis=0), 1.0, atol=1e-9)
    # Val/test transformed with train (not their own) stats.
    expected_va = (val - train.mean(axis=0)) / train.std(axis=0)
    expected_te = (test - train.mean(axis=0)) / train.std(axis=0)
    assert np.allclose(Xva, expected_va)
    assert np.allclose(Xte, expected_te)
    # Zero-variance feature -> std set to 1.0, no NaN.
    const = np.array([[1.0, 5.0], [1.0, 5.0], [1.0, 5.0]], dtype=float)
    s2 = _TrainOnlyScaler().fit(const)
    out = s2.transform(const)
    assert np.isfinite(out).all()
    assert s2.std_[0] == 1.0


def test_target_as_feature_rejected() -> None:
    df = _labelled_frame(40)
    df["my_target"] = df["target"]
    df["label"] = df["target"]
    df["forward_return"] = df["target"]
    with pytest.raises(ValueError, match="must not be in feature_columns"):
        build_dataset(df, ["f1", "my_target"], target_column="my_target", scale=False)
    with pytest.raises(ValueError, match="target-like"):
        build_dataset(df, ["f1", "label"], scale=False)


def test_missing_columns_raise() -> None:
    df = _labelled_frame(40)
    with pytest.raises(ValueError, match="missing columns"):
        build_dataset(df, ["f1", "nope"], scale=False)
    with pytest.raises(ValueError, match="missing columns"):
        build_dataset(df.drop(columns=["target"]), ["f1"], scale=False)


def test_ratios_must_sum_to_one() -> None:
    df = _labelled_frame(40)
    with pytest.raises(ValueError, match="must sum to 1"):
        build_dataset(df, ["f1", "f2"], train_ratio=0.8, val_ratio=0.1, test_ratio=0.2, scale=False)


def test_nan_target_rows_dropped_not_labelled() -> None:
    df = _labelled_frame(40)
    df.loc[5:7, "target"] = np.nan  # no truth for these rows
    split = build_dataset(df, ["f1", "f2"], scale=False)
    assert np.isfinite(split.y_train).all()
    assert np.isfinite(split.y_val).all()
    assert np.isfinite(split.y_test).all()
    assert split.metadata["dropped_nonfinite_or_nan_target_rows"]["train"] + \
           split.metadata["dropped_nonfinite_or_nan_target_rows"]["validation"] + \
           split.metadata["dropped_nonfinite_or_nan_target_rows"]["test"] >= 3


def test_nonfinite_feature_rows_dropped() -> None:
    df = _labelled_frame(40)
    df.loc[10, "f1"] = np.nan
    df.loc[11, "f2"] = np.inf
    split = build_dataset(df, ["f1", "f2"], scale=False)
    assert np.isfinite(split.X_train).all()
    assert np.isfinite(split.X_val).all()
    assert np.isfinite(split.X_test).all()
    assert split.metadata["dropped_nonfinite_or_nan_target_rows"]["train"] >= 1


def test_class_distributions_and_imbalance_reported() -> None:
    # targets cycle 0,1,2 -> balanced-ish; use a skewed frame to test imbalance.
    df = _labelled_frame(30)
    df["target"] = 0.0  # all UP -> extreme imbalance
    split = build_dataset(df, ["f1", "f2"], scale=False)
    for fold in ("train", "validation", "test"):
        dist = split.metadata["class_distribution"][fold]
        assert dist["classes"]["UP"]["count"] == dist["total"]
        assert dist["classes"]["DOWN"]["count"] == 0
        assert dist["classes"]["SIDEWAYS"]["count"] == 0
        assert dist["imbalance"]["ratio"] is None  # only one nonzero class
        assert dist["imbalance"]["majority_class"] == "UP"


def test_metadata_contains_leakage_guarantees() -> None:
    df = _labelled_frame(40)
    split = build_dataset(df, ["f1", "f2"], scale=True)
    g = split.metadata["leakage_guarantees"]
    assert g["target_not_in_features"] is True
    assert g["scaler_fit_on_train_only"] is True
    assert g["val_test_transformed_with_train_params"] is True
    assert g["no_future_feature_recomputation"] is True
    assert g["test_not_used_for_model_selection"] is True
    assert g["no_shuffle"] is True


def test_immutable_split_and_ordered_splits_property() -> None:
    df = _labelled_frame(40)
    split = build_dataset(df, ["f1", "f2"], scale=False)
    with pytest.raises(Exception):  # frozen dataclass
        split.X_train = split.X_train  # type: ignore[misc]
    folds = split.splits
    assert len(folds) == 3
    assert folds[0][0].shape[0] == split.n_train
    assert folds[1][0].shape[0] == split.n_val
    assert folds[2][0].shape[0] == split.n_test


def test_dtypes() -> None:
    df = _labelled_frame(40)
    split = build_dataset(df, ["f1", "f2"], scale=False)
    assert split.X_train.dtype == np.float32
    assert split.X_val.dtype == np.float32
    assert split.X_test.dtype == np.float32
    assert split.y_train.dtype == np.int64
    assert split.y_val.dtype == np.int64
    assert split.y_test.dtype == np.int64


def test_duplicate_dates_rejected() -> None:
    df = _labelled_frame(40)
    df.loc[1, "Date"] = df.loc[0, "Date"]  # duplicate date
    with pytest.raises(ValueError, match="duplicate date"):
        build_dataset(df, ["f1", "f2"], scale=False)


def test_print_summary_runs(capsys) -> None:
    df = _labelled_frame(40)
    build_dataset(df, ["f1", "f2"], scale=True)
    captured = capsys.readouterr()
    assert "Train date range" in captured.out
    assert "Validation date range" in captured.out
    assert "Test date range" in captured.out
    assert "Sample counts" in captured.out
    assert "Class distributions" in captured.out
    assert "imbalance ratio" in captured.out
