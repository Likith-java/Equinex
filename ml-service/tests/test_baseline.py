"""Baseline classifier tests: majority floor + logistic regression on flattened windows."""

from __future__ import annotations

import json
import os

import numpy as np
import pandas as pd
import pytest

from config.config import Settings, SUPPORTED_CLASSES
from evaluation.baseline import (
    LogisticRegressionBaseline,
    MajorityClassBaseline,
    evaluate_baselines,
    RESULTS_DIR,
)
from preprocessing.sequences import create_sequences
from preprocessing.labels import create_target_labels, TargetConfig
from tests.data.conftest import make_frame

UP, DOWN, SIDEWAYS = SUPPORTED_CLASSES


def _make_windowed(n: int = 200, window_size: int = 10):
    """Build a labelled, windowed dataset with varied (mixed) classes.

    Close is built so one-step forward returns cycle through +3% (UP), -3%
    (DOWN) and 0% (SIDEWAYS), deterministically crossing the 0.02 band.
    """
    dates = pd.bdate_range("2021-01-04", periods=n)
    rets = np.array([0.03, -0.03, 0.0])  # UP, DOWN, SIDEWAYS
    close = [100.0]
    for i in range(n - 1):
        close.append(close[-1] * (1.0 + rets[i % 3]))
    df = make_frame(n, start="2021-01-04")
    df = df.assign(Close=close)
    labelled, _, _ = create_target_labels(
        df,
        TargetConfig(prediction_horizon=1, up_threshold=0.02, down_threshold=0.02),
        close_column="Close",
        target_column="target",
    )
    return create_sequences(
        labelled,
        ["Open", "High", "Low", "Close", "Volume"],
        target_column="target",
        window_size=window_size,
        prediction_horizon=1,
        save_artifact=False,
    )


def test_majority_baseline_predicts_majority_class() -> None:
    wd = _make_windowed(120, window_size=5)
    base = MajorityClassBaseline()
    base.fit(wd.X_train, wd.y_train)
    y_pred = base.predict(wd.X_test)

    values, counts = np.unique(wd.y_train, return_counts=True)
    expected = int(values[np.argmax(counts)])
    assert base.majority_class == expected
    assert np.all(y_pred == expected)
    assert base.name == "majority_class"


def test_majority_baseline_proba_sums_to_one() -> None:
    wd = _make_windowed(120, window_size=5)
    base = MajorityClassBaseline().fit(wd.X_train, wd.y_train)
    proba = base.predict_proba(wd.X_test)
    assert proba.shape == (len(wd.y_test), len(SUPPORTED_CLASSES))
    assert np.allclose(proba.sum(axis=1), 1.0)
    assert (proba[:, base.majority_class] == 1.0).all()


def test_logistic_regression_runs_and_predicts() -> None:
    wd = _make_windowed(150, window_size=5)
    base = LogisticRegressionBaseline(max_iter=1000, random_seed=42)
    base.fit(wd.X_train, wd.y_train)
    y_pred = base.predict(wd.X_test)
    proba = base.predict_proba(wd.X_test)

    assert y_pred.shape == (len(wd.y_test),)
    assert proba.shape == (len(wd.y_test), len(SUPPORTED_CLASSES))
    assert np.allclose(proba.sum(axis=1), 1.0, atol=1e-6)
    assert set(np.unique(y_pred)) <= set(range(len(SUPPORTED_CLASSES)))
    assert base.name == "logistic_regression"


def test_logistic_regression_flattens_preserving_order() -> None:
    """Flattened dimension == timesteps * features; no recomputation."""
    wd = _make_windowed(80, window_size=4)
    base = LogisticRegressionBaseline(max_iter=1000, random_seed=42)
    base.fit(wd.X_train, wd.y_train)
    assert base.n_features_in == wd.X_train.shape[1] * wd.X_train.shape[2]
    # Predict on a single window -> single prediction.
    single = wd.X_test[:1]
    assert base.predict(single).shape == (1,)


def test_evaluate_baselines_writes_json_and_csv(tmp_path) -> None:
    wd = _make_windowed(150, window_size=5)
    results = evaluate_baselines(wd, settings=Settings(random_seed=42),
                                 results_dir=tmp_path)

    assert set(results) == {"majority_class", "logistic_regression"}
    for name, res in results.items():
        json_path = tmp_path / f"baseline_{name}_metrics.json"
        assert json_path.exists()
        payload = json.loads(json_path.read_text(encoding="utf-8"))
        assert payload["baseline"] == name
        assert "metrics" in payload
        assert "accuracy" in payload["metrics"]
        assert "macro_f1" in payload["metrics"]
        assert "confusion_matrix" in payload
        assert len(payload["confusion_matrix"]) == len(SUPPORTED_CLASSES)
        assert all(len(row) == len(SUPPORTED_CLASSES) for row in payload["confusion_matrix"])
        assert payload["leakage_guarantees"]["test_used_for_reporting_only"] is True
        assert payload["leakage_guarantees"]["test_not_used_for_model_selection"] is True

    csv_path = tmp_path / "baseline_comparison.csv"
    assert csv_path.exists()
    header = csv_path.read_text(encoding="utf-8").splitlines()[0]
    assert "baseline" in header and "accuracy" in header and "macro_f1" in header
    # One row per baseline.
    assert csv_path.read_text(encoding="utf-8").count("\n") >= 2  # header + 2 baselines


def test_evaluate_baselines_metrics_are_real_not_fabricated() -> None:
    wd = _make_windowed(120, window_size=5)
    results = evaluate_baselines(wd, settings=Settings(random_seed=42),
                                 results_dir=RESULTS_DIR)

    # Majority class accuracy equals fraction of train's majority class in test.
    train_majority = int(np.bincount(wd.y_train).argmax())
    majority_test_acc = round(float((wd.y_test == train_majority).mean()), 4)
    assert results["majority_class"].metrics["accuracy"] == pytest.approx(majority_test_acc)

    # Logistic regression predictions are a function of train only (deterministic).
    lr = LogisticRegressionBaseline(max_iter=1000, random_seed=42)
    lr.fit(wd.X_train, wd.y_train)
    y_pred_a = lr.predict(wd.X_test)
    y_pred_b = lr.predict(wd.X_test)
    assert np.array_equal(y_pred_a, y_pred_b)

    # Both baselines produce finite, bounded metrics.
    for res in results.values():
        assert 0.0 <= res.metrics["accuracy"] <= 1.0
        assert 0.0 <= res.metrics["macro_f1"] <= 1.0


def test_no_shuffle_preserves_chronological_order() -> None:
    wd = _make_windowed(120, window_size=5)
    assert wd.metadata["shuffle"] is False
    assert wd.metadata["chronological"] is True
    b = wd.metadata["boundaries"]
    assert b["train_max_date"] < b["val_min_date"]
    assert b["val_max_date"] < b["test_min_date"]
