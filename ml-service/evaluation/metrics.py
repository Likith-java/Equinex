"""Model-evaluation metrics (pure NumPy, deterministic).

No model is needed to exercise these functions: they map ``(y_true, y_pred)``
to scalar/structured results.  Model classes are mapped to indices of
``SUPPORTED_CLASSES``.

Zero-division handling
----------------------
Metrics for a class that never appears in ``y_true`` are ``0.0`` (precision /
F1) or ``0.0`` recall — never NaN — so report writers don't choke.
"""

from __future__ import annotations

import numpy as np

from config.config import SUPPORTED_CLASSES


def confusion_matrix(
    y_true: np.ndarray,
    y_pred: np.ndarray,
    n_classes: int | None = None,
) -> np.ndarray:
    """Integer confusion matrix ``C[i, j]`` = count(true=i, pred=j)."""
    n = (n_classes or len(SUPPORTED_CLASSES)) + 1
    matrix = np.zeros((n, n), dtype=np.int64)
    true = np.asarray(y_true, dtype=np.int64)
    pred = np.asarray(y_pred, dtype=np.int64)
    np.add.at(matrix, (true, pred), 1)
    return matrix[:n - 1, :n - 1]


def precision_recall_f1(
    y_true: np.ndarray,
    y_pred: np.ndarray,
    n_classes: int | None = None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Per-class precision, recall, F1 as (3, n_classes) arrays."""
    n = n_classes or len(SUPPORTED_CLASSES)
    cm = confusion_matrix(y_true, y_pred, n)
    tp = np.diag(cm).astype(np.float64)
    tp_fp = cm.sum(axis=0).astype(np.float64)   # predicted per class
    tp_fn = cm.sum(axis=1).astype(np.float64)   # actual per class
    precision = np.zeros_like(tp)
    recall = np.zeros_like(tp)
    np.divide(tp, tp_fp, out=precision, where=tp_fp > 0)
    np.divide(tp, tp_fn, out=recall, where=tp_fn > 0)
    denominator = precision + recall
    f1 = np.zeros_like(tp)
    np.divide(2 * precision * recall, denominator, out=f1, where=denominator > 0)
    return precision, recall, f1


def overall_accuracy(y_true: np.ndarray, y_pred: np.ndarray) -> float:
    y_true = np.asarray(y_true)
    y_pred = np.asarray(y_pred)
    if len(y_true) == 0:
        return 0.0
    return float((y_true == y_pred).mean())


def directional_accuracy(y_true: np.ndarray, y_pred: np.ndarray) -> float:
    """Accuracy restricted to directional classes (UP=0 and DOWN=1).

    Ignores SIDEWAYS rows so the report can show how often the model gets the
    *direction* right when it commits to one.  Returns 0.0 with no examples.
    """
    true = np.asarray(y_true)
    pred = np.asarray(y_pred)
    mask = (true == 0) | (true == 1)
    if not np.any(mask):
        return 0.0
    return float((true[mask] == pred[mask]).mean())


def class_balance(y_true: np.ndarray, n_classes: int | None = None) -> dict[str, float]:
    """Fraction of samples in each class (helps flag SIDEWAYS dominance)."""
    n = n_classes or len(SUPPORTED_CLASSES)
    true = np.asarray(y_true, dtype=np.int64)
    total = len(true) or 1
    counts = np.bincount(true, minlength=n)
    return {SUPPORTED_CLASSES[i]: float(counts[i] / total) for i in range(n)}


def report(y_true: np.ndarray, y_pred: np.ndarray) -> dict[str, object]:
    """Structured evaluation report for one fold / model."""
    y_true = np.asarray(y_true)
    y_pred = np.asarray(y_pred)
    n = len(SUPPORTED_CLASSES)
    precision, recall, f1 = precision_recall_f1(y_true, y_pred, n)
    per_class = {}
    for i, name in enumerate(SUPPORTED_CLASSES):
        support = int((y_true == i).sum())
        per_class[name] = {
            "precision": round(float(precision[i]), 4),
            "recall": round(float(recall[i]), 4),
            "f1": round(float(f1[i]), 4),
            "support": support,
        }
    total = int(len(y_true))
    weighted_f1 = (
        round(sum(pc["f1"] * pc["support"] for pc in per_class.values()) / total, 4)
        if total > 0 else 0.0
    )
    return {
        "n_samples": total,
        "accuracy": round(overall_accuracy(y_true, y_pred), 4),
        "directional_accuracy": round(directional_accuracy(y_true, y_pred), 4),
        "macro_f1": round(float(f1.mean()), 4),
        "weighted_f1": weighted_f1,
        "class_balance": class_balance(y_true, n),
        "per_class": per_class,
    }