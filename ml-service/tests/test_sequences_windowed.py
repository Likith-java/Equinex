"""Tests for create_sequences: leakage-safe windowing + train-only scaling."""

from __future__ import annotations

import os

import numpy as np
import pandas as pd
import pytest

from preprocessing.sequences import (
    PREPROCESSING_VERSION,
    StandardScaler,
    create_sequences,
    load_preprocessing_artifact,
    split_frame_by_ratio,
)
from preprocessing.labels import CLASS_TO_INDEX, create_target_labels, TargetConfig
from config.config import Settings

UP, DOWN, SIDEWAYS = ("UP", "DOWN", "SIDEWAYS")


def _make_labelled_frame(n: int = 60) -> pd.DataFrame:
    """Frame with Date, two causal features, Close and a forward 'target' label."""
    dates = pd.bdate_range("2021-01-04", periods=n)
    close = pd.Series(np.linspace(100.0, 100.0 + n, n), index=dates)
    df = pd.DataFrame(
        {
            "Date": dates,
            "f1": np.arange(n, dtype=float) * 0.1,        # strictly increasing over time
            "f2": np.arange(n, dtype=float) * -0.05 + 10.0,
            "Close": close.values,
        }
    )
    labelled, _, _ = create_target_labels(
        df,
        TargetConfig(prediction_horizon=1, up_threshold=0.02, down_threshold=0.02),
        close_column="Close",
        target_column="target",
    )
    return labelled


def _chronological_splits(df: pd.DataFrame):
    return split_frame_by_ratio(df.sort_values("Date"), 0.70, 0.15, 0.15)


def test_window_shape_and_target_alignment() -> None:
    """X is (samples, window, features); y equals the label at each window end."""
    df = _make_labelled_frame(50)
    wd = create_sequences(df, ["f1", "f2"], target_column="target",
                          window_size=5, prediction_horizon=1, save_artifact=False)

    assert wd.X_train.shape[1:] == (5, 2)
    assert wd.X_val.shape[1:] == (5, 2)
    assert wd.X_test.shape[1:] == (5, 2)
    assert wd.y_train.ndim == 1 and wd.y_val.ndim == 1 and wd.y_test.ndim == 1

    tr, _, _ = _chronological_splits(df)
    # train rows 0..n_train-1; window end positions = window_size-1 .. n_train-1
    expected_train_y = tr["target"].to_numpy()[5 - 1:].astype(np.int64)
    assert np.array_equal(wd.y_train, expected_train_y)

    # Last timestep of first window == scaled features at the target bar (row index 4).
    scaler = wd.scaler
    raw_row4 = tr[["f1", "f2"]].to_numpy(dtype=np.float64)[4]
    assert np.allclose(wd.X_train[0, -1, :], (raw_row4 - scaler.mean_) / scaler.scale_)


def test_temporal_ordering_within_every_window() -> None:
    """Features inside a window increase strictly in time (f1 is time-ordered)."""
    df = _make_labelled_frame(80)
    wd = create_sequences(df, ["f1", "f2"], window_size=10, save_artifact=False)

    for X in (wd.X_train, wd.X_val, wd.X_test):
        if len(X) == 0:
            continue
        diffs = np.diff(X[:, :, 0], axis=1)
        assert (diffs > 0).all(), "f1 must strictly increase within a window"


def test_no_future_values_inside_window() -> None:
    """A window ending at bar t only contains rows up to t (no future)."""
    df = _make_labelled_frame(50)
    wd = create_sequences(df, ["f1", "f2"], window_size=5, save_artifact=False)

    tr, _, _ = _chronological_splits(df)
    scaler = wd.scaler
    raw = tr[["f1", "f2"]].to_numpy(dtype=np.float64)
    assert np.allclose(wd.X_train[0], (raw[0:5] - scaler.mean_) / scaler.scale_)
    assert np.allclose(wd.X_train[-1], (raw[len(raw) - 5:len(raw)] - scaler.mean_) / scaler.scale_)


def test_strict_date_separation_no_shuffle() -> None:
    df = _make_labelled_frame(80)
    wd = create_sequences(df, ["f1", "f2"], window_size=5, save_artifact=False)

    b = wd.metadata["boundaries"]
    assert b["train_max_date"] is not None and b["val_min_date"] is not None
    assert b["val_max_date"] is not None and b["test_min_date"] is not None
    assert b["train_max_date"] < b["val_min_date"], b
    assert b["val_max_date"] < b["test_min_date"], b
    assert wd.metadata["strict_date_ordering"] is True
    assert wd.metadata["shuffle"] is False
    assert wd.metadata["chronological"] is True

    dr = wd.metadata["date_ranges"]
    assert dr["train"]["max"] < dr["validation"]["min"]
    assert dr["validation"]["max"] < dr["test"]["min"]


def test_scaler_fit_on_train_only() -> None:
    df = _make_labelled_frame(80)
    wd = create_sequences(df, ["f1", "f2"], window_size=5, save_artifact=False)

    tr, _, _ = _chronological_splits(df)
    raw_train = tr[["f1", "f2"]].to_numpy(dtype=np.float64)

    assert np.allclose(wd.scaler.mean_, raw_train.mean(axis=0), atol=1e-9)
    assert np.allclose(wd.scaler.scale_, raw_train.std(axis=0), atol=1e-9)
    assert wd.metadata["scaler_fit_on"] == "train_only"
    assert wd.metadata["leakage_guarantees"]["scaler_fit_on_train_only"] is True
    assert wd.metadata["leakage_guarantees"]["val_test_transformed_with_train_params"] is True


def test_configurable_window_sizes_without_source_change() -> None:
    """20 / 30 / 60 all supported purely through configuration."""
    df = _make_labelled_frame(200)
    for ws in (20, 30, 60):
        wd = create_sequences(df, ["f1", "f2"], window_size=ws, save_artifact=False)
        assert wd.X_train.shape[1] == ws
        assert wd.X_val.shape[1] == ws
        assert wd.X_test.shape[1] == ws
        assert wd.metadata["window_size"] == ws


def test_uses_settings_window_size_and_horizon() -> None:
    df = _make_labelled_frame(100)
    settings = Settings(window_size=30, prediction_horizon=5)
    wd = create_sequences(df, ["f1", "f2"], settings=settings, save_artifact=False)
    assert wd.metadata["window_size"] == 30
    assert wd.metadata["prediction_horizon"] == 5


def test_target_not_allowed_as_feature() -> None:
    df = _make_labelled_frame(40).copy()
    df["label"] = df["target"]
    df["forward_return"] = df["target"]
    with pytest.raises(ValueError, match="must not be in feature_columns"):
        create_sequences(df, ["f1", "target"], target_column="target", save_artifact=False)
    with pytest.raises(ValueError, match="target-like"):
        create_sequences(df, ["f1", "label"], save_artifact=False)
    with pytest.raises(ValueError, match="target-like"):
        create_sequences(df, ["f1", "forward_return"], save_artifact=False)


def test_artifact_contains_required_metadata(tmp_path) -> None:
    df = _make_labelled_frame(60)
    wd = create_sequences(df, ["f1", "f2"], window_size=30, prediction_horizon=1,
                          artifact_dir=tmp_path, save_artifact=True)

    assert wd.scaler_path is not None and wd.artifact_path is not None
    assert os.path.exists(wd.scaler_path)
    assert os.path.exists(wd.artifact_path)

    artifact = load_preprocessing_artifact(wd.artifact_path)
    assert artifact["schema_version"] == "1.0"
    assert artifact["preprocessing_version"] == PREPROCESSING_VERSION
    assert artifact["window_size"] == 30
    assert artifact["prediction_horizon"] == 1
    assert artifact["feature_columns"] == ["f1", "f2"]
    assert artifact["label_mapping"] == dict(CLASS_TO_INDEX)
    assert set(artifact["classes"]) == {UP, DOWN, SIDEWAYS}
    assert artifact["scaler"] is not None
    assert artifact["scaler_path"] == wd.scaler_path
    assert artifact["leakage_guarantees"]["no_future_values_in_window"] is True
    assert artifact["leakage_guarantees"]["target_is_forward_label_not_recomputed"] is True

    scaler = artifact["scaler"]
    X = np.array([[1.0, 2.0], [3.0, 4.0]], dtype=float)
    out = scaler.transform(X)
    assert out.shape == (2, 2)
    assert np.isfinite(out).all()


def test_class_distributions_and_imbalance_reported() -> None:
    df = _make_labelled_frame(60).copy()
    df["target"] = 0.0  # single class -> imbalance path
    wd = create_sequences(df, ["f1", "f2"], target_column="target", save_artifact=False)
    for fold in ("train", "validation", "test"):
        dist = wd.metadata["class_distribution"][fold]
        assert dist["classes"]["UP"]["count"] == dist["total"]
        assert dist["imbalance"]["ratio"] is None


def test_dtypes_and_immutability() -> None:
    df = _make_labelled_frame(50)
    wd = create_sequences(df, ["f1", "f2"], save_artifact=False)
    assert wd.X_train.dtype == np.float32
    assert wd.X_val.dtype == np.float32
    assert wd.X_test.dtype == np.float32
    assert wd.y_train.dtype == np.int64
    assert wd.y_val.dtype == np.int64
    assert wd.y_test.dtype == np.int64
    with pytest.raises(Exception):  # frozen dataclass
        wd.X_train = wd.X_train  # type: ignore[misc]


def test_standard_scaler_zero_variance_safe() -> None:
    const = np.array([[1.0, 5.0], [1.0, 5.0], [1.0, 5.0]], dtype=float)
    scaler = StandardScaler().fit(const)
    assert scaler.scale_[0] == 1.0
    assert np.isfinite(scaler.transform(const)).all()


def test_missing_columns_raise() -> None:
    df = _make_labelled_frame(40)
    with pytest.raises(ValueError, match="missing columns"):
        create_sequences(df, ["f1", "nope"], save_artifact=False)
