"""Baseline classifiers for establishing a trustworthy reference point.

Purpose
-------
Establish a reference point against which the CNN, CNN-LSTM, CNN-GRU and the
ensemble can be evaluated.  These baselines are deliberately simple: the goal
is NOT to produce a high score.  The goal is to produce a trustworthy,
reproducible floor that any later neural-network improvement must be compared
against.

Baselines
---------
* ``MajorityClassBaseline`` — predicts the single most frequent class in the
  training fold for every sample.  Captures the "always predict SIDEWAYS"
  floor that is common in imbalanced financial data.
* ``LogisticRegressionBaseline`` — flattens each window
  ``(timesteps, features) -> (timesteps * features,)`` and fits a multinomial
  logistic regression.  Features are already scaled with train-only statistics
  (see :mod:`preprocessing.sequences`), so no additional fitting touches
  validation/test data.

Leakage guarantees
------------------
* No random shuffling before sequence generation (windows are built
  chronologically by :func:`preprocessing.sequences.create_sequences`).
* No future values inside an input window (windows are ``X[t-W+1 .. t]``).
* Scaler is fit on train only; val/test/inference use train statistics.
* Test data is used ONLY for final reporting — never to select hyperparameters,
  thresholds, architecture, or ensemble weights.

Outputs
-------
Results are written to ``evaluation/results/`` as:
* ``baseline_<name>_metrics.json`` — per-baseline structured report.
* ``baseline_comparison.csv`` — comparison-friendly row-per-baseline table.

All numbers come from actual model predictions on held-out test data; nothing
is fabricated.
"""

from __future__ import annotations

import csv
import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable

import numpy as np
from sklearn.linear_model import LogisticRegression

from config.config import Settings, SUPPORTED_CLASSES
from evaluation.metrics import report
from preprocessing.sequences import WindowedDataset

RESULTS_DIR: Path = Path(__file__).resolve().parent / "results"
BASELINE_SCHEMA_VERSION = "1.0.0"

# Flattening keeps temporal order within a window: t-W+1 .. t, feature by
# feature.  This summarizes each window without ever looking ahead.
FLATTEN_ORDER: str = "c"  # row-major: timestep-major, then feature


class MajorityClassBaseline:
    """Predict the single most frequent training class for every sample."""

    def __init__(self) -> None:
        self.majority_class: int | None = None
        self.majority_name: str | None = None
        self.n_train: int = 0

    def fit(self, X_train: np.ndarray, y_train: np.ndarray) -> "MajorityClassBaseline":
        """Fit on ``(X, y)``; ``X`` is ignored (majority rule needs only labels)."""
        y_train = np.asarray(y_train, dtype=np.int64)
        self.n_train = int(len(y_train))
        values, counts = np.unique(y_train, return_counts=True)
        self.majority_class = int(values[np.argmax(counts)])
        self.majority_name = SUPPORTED_CLASSES[self.majority_class]
        return self

    def predict(self, X: np.ndarray) -> np.ndarray:
        if self.majority_class is None:
            raise RuntimeError("fit must be called before predict")
        return np.full(int(len(X)), self.majority_class, dtype=np.int64)

    def predict_proba(self, X: np.ndarray) -> np.ndarray:
        if self.majority_class is None:
            raise RuntimeError("fit must be called before predict_proba")
        proba = np.zeros((int(len(X)), len(SUPPORTED_CLASSES)), dtype=np.float64)
        proba[:, self.majority_class] = 1.0
        return proba

    @property
    def name(self) -> str:
        return "majority_class"


class LogisticRegressionBaseline:
    """Multinomial logistic regression on flattened windows.

    Each window ``X[t-W+1 .. t]`` of shape ``(W, F)`` is flattened to
    ``(W * F,)`` preserving row-major temporal order.  No feature is
    recomputed and no future information enters the vector.
    """

    def __init__(
        self,
        max_iter: int = 2000,
        random_seed: int = 42,
        class_weight: str | dict | None = None,
    ) -> None:
        self.max_iter = max_iter
        self.random_seed = random_seed
        self.class_weight = class_weight
        self.model: LogisticRegression | None = None
        self.n_features_in: int | None = None
        self.window_size: int | None = None
        self.n_features: int | None = None

    def _flatten(self, X: np.ndarray) -> np.ndarray:
        X = np.asarray(X, dtype=np.float64)
        if X.ndim != 3:
            raise ValueError(f"X must be 3D (samples, timesteps, features), got ndim={X.ndim}")
        if self.window_size is not None and X.shape[1] != self.window_size:
            raise ValueError(
                f"expected {self.window_size} timesteps, got {X.shape[1]}"
            )
        n_samples, n_timesteps, n_features = X.shape
        self.window_size = n_timesteps
        self.n_features = n_features
        self.n_features_in = n_timesteps * n_features
        return X.reshape(n_samples, n_timesteps * n_features, order=FLATTEN_ORDER)

    def fit(self, X_train: np.ndarray, y_train: np.ndarray) -> "LogisticRegressionBaseline":
        X_flat = self._flatten(X_train)
        y_train = np.asarray(y_train, dtype=np.int64)
        self.model = LogisticRegression(
            solver="lbfgs",
            max_iter=self.max_iter,
            random_state=self.random_seed,
            class_weight=self.class_weight,
        )
        self.model.fit(X_flat, y_train)
        return self

    def predict(self, X: np.ndarray) -> np.ndarray:
        if self.model is None:
            raise RuntimeError("fit must be called before predict")
        return self.model.predict(self._flatten(X))

    def predict_proba(self, X: np.ndarray) -> np.ndarray:
        if self.model is None:
            raise RuntimeError("fit must be called before predict_proba")
        return self.model.predict_proba(self._flatten(X))

    @property
    def name(self) -> str:
        return "logistic_regression"


# ---------------------------------------------------------------------------
# runner
# ---------------------------------------------------------------------------


@dataclass
class BaselineResult:
    name: str
    metrics: dict
    confusion_matrix: list[list[int]]
    n_train: int
    n_test: int


def _ensure_results_dir() -> Path:
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    return RESULTS_DIR


def _save_json(path: Path, payload: dict) -> None:
    path.write_text(json.dumps(payload, indent=2), encoding="utf-8")


def _append_comparison_csv(path: Path, rows: Iterable[dict], fieldnames: list[str]) -> None:
    exists = path.exists()
    with open(path, "a", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=fieldnames)
        if not exists:
            writer.writeheader()
        for row in rows:
            writer.writerow(row)


def evaluate_baselines(
    windowed: WindowedDataset,
    settings: Settings | None = None,
    results_dir: str | Path | None = None,
) -> dict[str, BaselineResult]:
    """Evaluate the majority-class and logistic-regression baselines on test.

    Args:
        windowed: a :class:`WindowedDataset` produced by
            :func:`preprocessing.sequences.create_sequences` (chronological,
            train-only scaled, no shuffle).
        settings: optional :class:`config.config.Settings` for seed and
            class-weighting policy.
        results_dir: directory for the JSON/CSV outputs (defaults to
            ``evaluation/results/``).

    Returns:
        ``{baseline_name: BaselineResult}``.  Each result carries the structured
        metrics report, confusion matrix, and train/test counts.

    Side effects:
        Writes per-baseline JSON and a combined comparison CSV to
        ``results_dir``.  Nothing is written to the test fold other than the
        report.
    """
    if results_dir is None:
        results_dir = RESULTS_DIR
    results_dir = Path(results_dir)
    _ensure_results_dir()

    random_seed = int(getattr(settings, "random_seed", 42)) if settings is not None else 42
    class_weight = getattr(settings, "class_weight", None) if settings is not None else None

    X_train, y_train = windowed.X_train, windowed.y_train
    X_test, y_test = windowed.X_test, windowed.y_test

    if len(X_test) == 0:
        raise ValueError("test fold is empty; cannot evaluate baselines without test data")

    baselines: list = [
        MajorityClassBaseline(),
        LogisticRegressionBaseline(max_iter=2000, random_seed=random_seed,
                                   class_weight=class_weight),
    ]

    results: dict[str, BaselineResult] = {}
    comparison_rows: list[dict] = []

    for base in baselines:
        base.fit(X_train, y_train)
        y_pred = base.predict(X_test)
        metrics = report(y_test, y_pred)
        cm = confusion = evaluation_confusion_matrix(y_test, y_pred).tolist()

        result = BaselineResult(
            name=base.name,
            metrics=metrics,
            confusion_matrix=cm,
            n_train=int(len(y_train)),
            n_test=int(len(y_test)),
        )
        results[base.name] = result

        comparison_rows.append({
            "baseline": base.name,
            "n_train": result.n_train,
            "n_test": result.n_test,
            "accuracy": metrics["accuracy"],
            "directional_accuracy": metrics["directional_accuracy"],
            "macro_f1": metrics["macro_f1"],
            "weighted_f1": metrics["weighted_f1"],
            "precision_up": metrics["per_class"]["UP"]["precision"],
            "recall_up": metrics["per_class"]["UP"]["recall"],
            "f1_up": metrics["per_class"]["UP"]["f1"],
            "precision_down": metrics["per_class"]["DOWN"]["precision"],
            "recall_down": metrics["per_class"]["DOWN"]["recall"],
            "f1_down": metrics["per_class"]["DOWN"]["f1"],
            "precision_sideways": metrics["per_class"]["SIDEWAYS"]["precision"],
            "recall_sideways": metrics["per_class"]["SIDEWAYS"]["recall"],
            "f1_sideways": metrics["per_class"]["SIDEWAYS"]["f1"],
            "support_up": metrics["per_class"]["UP"]["support"],
            "support_down": metrics["per_class"]["DOWN"]["support"],
            "support_sideways": metrics["per_class"]["SIDEWAYS"]["support"],
        })

        # Per-baseline JSON.
        payload = {
            "schema_version": BASELINE_SCHEMA_VERSION,
            "baseline": base.name,
            "purpose": "reference baseline for CNN / CNN-LSTM / CNN-GRU / ensemble; "
                       "not a performance target",
            "n_train": result.n_train,
            "n_test": result.n_test,
            "metrics": metrics,
            "confusion_matrix": cm,
            "class_names": list(SUPPORTED_CLASSES),
            "random_seed": random_seed,
            "leakage_guarantees": {
                "no_shuffle_before_sequences": True,
                "no_future_values_in_window": True,
                "scaler_fit_on_train_only": True,
                "test_used_for_reporting_only": True,
                "test_not_used_for_model_selection": True,
            },
        }
        _save_json(results_dir / f"baseline_{base.name}_metrics.json", payload)

    # Comparison-friendly CSV.
    fieldnames = [
        "baseline", "n_train", "n_test", "accuracy", "directional_accuracy",
        "macro_f1", "weighted_f1",
        "precision_up", "recall_up", "f1_up",
        "precision_down", "recall_down", "f1_down",
        "precision_sideways", "recall_sideways", "f1_sideways",
        "support_up", "support_down", "support_sideways",
    ]
    _append_comparison_csv(results_dir / "baseline_comparison.csv", comparison_rows, fieldnames)

    _print_summary(results)
    return results


def evaluation_confusion_matrix(y_true: np.ndarray, y_pred: np.ndarray) -> np.ndarray:
    """Thin wrapper around evaluation.metrics.confusion_matrix."""
    from evaluation.metrics import confusion_matrix
    return confusion_matrix(y_true, y_pred, len(SUPPORTED_CLASSES))


def _print_summary(results: dict[str, BaselineResult]) -> None:
    print("=== Baseline evaluation (reference floor; not a performance target) ===")
    for name, res in results.items():
        m = res.metrics
        print(f"\nBaseline: {name}  (train={res.n_train}, test={res.n_test})")
        print(f"  accuracy        : {m['accuracy']:.4f}")
        print(f"  directional_acc : {m['directional_accuracy']:.4f}")
        print(f"  macro_f1        : {m['macro_f1']:.4f}")
        print(f"  weighted_f1     : {m['weighted_f1']:.4f}")
        print("  per-class       :")
        for cls in SUPPORTED_CLASSES:
            pc = m["per_class"][cls]
            print(
                f"    {cls:9s} P={pc['precision']:.4f} "
                f"R={pc['recall']:.4f} F1={pc['f1']:.4f} support={pc['support']}"
            )
        print("  confusion matrix (rows=true, cols=pred):")
        print(np.array(res.confusion_matrix))
    print(
        "\nResults written to: evaluation/results/"
        "(baseline_<name>_metrics.json, baseline_comparison.csv)"
    )
    print(
        "NOTE: any later neural-network improvement (CNN / CNN-LSTM / CNN-GRU / "
        "ensemble) must be compared against these baselines.  Beating the "
        "majority-class floor is the minimum requirement."
    )
    print("=" * 70)
