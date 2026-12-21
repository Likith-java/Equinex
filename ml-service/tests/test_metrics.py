"""Evaluation metrics: pure function contracts and zero-division safety."""

from __future__ import annotations

import numpy as np
import pytest

from evaluation.metrics import (
    class_balance,
    confusion_matrix,
    directional_accuracy,
    overall_accuracy,
    precision_recall_f1,
    report,
)


def test_confusion_matrix_counts() -> None:
    y_true = np.asarray([0, 0, 1, 1, 2, 2, 2])
    y_pred = np.asarray([0, 1, 1, 2, 2, 2, 0])
    cm = confusion_matrix(y_true, y_pred)
    assert cm.shape == (3, 3)
    assert cm[0, 0] == 1 and cm[0, 1] == 1
    assert cm[1, 1] == 1 and cm[1, 2] == 1
    assert cm[2, 2] == 2 and cm[2, 0] == 1


def test_precision_recall_f1_basic() -> None:
    y_true = np.asarray([0] * 4 + [1] * 4 + [2] * 2)        # length 10
    y_pred = np.asarray([0] * 3 + [1] * 4 + [2] * 3)        # length 10
    p, r, f = precision_recall_f1(y_true, y_pred)
    assert p.shape == r.shape == f.shape == (3,)
    assert np.isfinite(p).all() and np.isfinite(r).all() and np.isfinite(f).all()


def test_zero_division_never_nan() -> None:
    y_true = np.asarray([0, 0, 0])   # classes 1,2 never present
    y_pred = np.asarray([1, 1, 1])   # never predicted 0 or 2
    p, r, f = precision_recall_f1(y_true, y_pred)
    assert not (np.isnan(p).any() or np.isnan(r).any() or np.isnan(f).any())
    assert all(float(x) >= 0.0 for x in [p.max(), r.max(), f.max()])


def test_overall_accuracy() -> None:
    assert overall_accuracy(np.asarray([0, 1, 2]), np.asarray([0, 1, 2])) == 1.0
    assert overall_accuracy(np.asarray([0, 1, 2]), np.asarray([0, 0, 0])) == pytest.approx(1 / 3)
    assert overall_accuracy(np.asarray([]), np.asarray([])) == 0.0


def test_directional_accuracy_ignores_sideways() -> None:
    y_true = np.asarray([0, 0, 1, 2])
    y_pred = np.asarray([0, 1, 1, 2])
    # directional rows (UP=0/DOWN=1): 2 of 3 correct -> 2/3
    assert directional_accuracy(y_true, y_pred) == pytest.approx(2 / 3)
    assert directional_accuracy(np.asarray([2, 2]), np.asarray([2, 2])) == 0.0  # no directional rows


def test_class_balance() -> None:
    y = np.asarray([0, 0, 0, 1])
    bal = class_balance(y)
    assert bal["UP"] == pytest.approx(0.75)
    assert bal["DOWN"] == pytest.approx(0.25)
    assert bal["SIDEWAYS"] == pytest.approx(0.0)


def test_report_shape() -> None:
    y_true = np.asarray([0, 0, 0, 1, 1, 2])
    y_pred = np.asarray([0, 0, 1, 1, 2, 2])
    out = report(y_true, y_pred)
    for key in ("n_samples", "accuracy", "directional_accuracy", "macro_f1", "class_balance", "per_class"):
        assert key in out
    assert out["n_samples"] == 6
    assert set(out["per_class"]) == {"UP", "DOWN", "SIDEWAYS"}
    for meta in out["per_class"].values():
        assert set(meta) == {"precision", "recall", "f1", "support"}