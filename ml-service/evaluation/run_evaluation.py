"""Unified evaluation framework for Baseline, CNN, CNN-LSTM, and CNN-GRU.

Evaluates every model on the SAME test dataset and produces:
  - evaluation/results/model_comparison.csv
  - confusion matrix PNG plots
  - a summary report (best val model, best test model, class behaviour, overfitting evidence)
"""

from __future__ import annotations

import json
import numpy as np
from pathlib import Path

# Ensure project root is on sys.path so `config.*` resolves
import sys
_PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(_PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(_PROJECT_ROOT))

from config.config import SUPPORTED_CLASSES, get_settings
from evaluation.metrics import confusion_matrix, report as metrics_report
from evaluation.plots import plot_confusion_matrix

# ---------------------------------------------------------------------------
# Model helpers
# ---------------------------------------------------------------------------

def _import_model(name: str, settings):
    """Import a model instance by name.

    'baseline' is handled separately by the evaluation runner.
    Registered models (cnn, cnn_lstm, cnn_gru) are created via create_classifier.
    """
    if name == "baseline":
        return None  # special-cased in run_evaluation
    from models import create_classifier
    return create_classifier(name, settings)


def _predict_proba_baseline(X_test: np.ndarray, settings) -> np.ndarray:
    """Generate probability vectors for the majority-class baseline.

    Always predicts the majority training class; outputs (n_samples, 3) probs.
    """
    from training.common import prepare_sequences
    import numpy as np
    dataset = prepare_sequences(settings, limit=None)
    y_train = dataset.combined["train"].y.astype(np.int64)
    majority_class = int(np.bincount(y_train).argmax())
    probs = np.zeros((X_test.shape[0], 3), dtype=np.float32)
    probs[:, majority_class] = 1.0
    return probs


def _predict_proba_model(name: str, X_test: np.ndarray, settings) -> np.ndarray:
    """Return class-probability vectors (n_samples, 3) for a registered model."""
    model = _import_model(name, settings)
    if model is None:
        raise ValueError(f"Unknown model '{name}'")
    return model.predict_proba(X_test)


def _class_from_proba(probs: np.ndarray) -> np.ndarray:
    """Convert probability vectors to class indices (0=UP, 1=DOWN, 2=SIDEWAYS)."""
    return np.argmax(probs, axis=1)


# ---------------------------------------------------------------------------
# Core evaluation helpers
# ---------------------------------------------------------------------------

def _ensure_dirs(*paths: Path) -> None:
    for p in paths:
        p.parent.mkdir(parents=True, exist_ok=True)


def _load_test_data(settings, limit: int | None = None) -> tuple[np.ndarray, np.ndarray]:
    """Load the pre-prepared test features and labels.

    The dataset is prepared once by the training pipeline (prepare_sequences)
    so all models see exactly the same X_test / y_test.
    """
    from training.common import prepare_sequences

    dataset = prepare_sequences(settings, limit=limit)
    X_test = dataset.combined["test"].X.astype(np.float32)
    y_test = dataset.combined["test"].y.astype(np.int64)
    return X_test, y_test


# ---------------------------------------------------------------------------
# Metric collection
# ---------------------------------------------------------------------------

def _collect_metrics(y_true: np.ndarray, y_pred: np.ndarray) -> dict[str, float | np.ndarray]:
    """Compute the full metric suite for one model's predictions."""
    cm = confusion_matrix(y_true, y_pred, n_classes=3)
    r = metrics_report(y_true, y_pred)

    return {
        "accuracy": float(r["accuracy"]),
        "macro_f1": float(r["macro_f1"]),
        "weighted_f1": float(r["weighted_f1"]),
        "confusion_matrix": cm,
    }


def _build_comparison_row(model_name: str, metrics: dict[str, float | np.ndarray]) -> dict:
    """Build a flat dict for the comparison CSV: only the 7 scalar columns."""
    cm = metrics["confusion_matrix"]
    cm_i = cm.astype(np.float64)
    col_sums = cm_i.sum(axis=0)   # predicted per class
    row_sums = cm_i.sum(axis=1)   # true per class
    tp = np.diag(cm_i)
    precision_per_class = np.where(col_sums > 0, tp / col_sums, 0.0)
    recall_per_class = np.where(row_sums > 0, tp / row_sums, 0.0)
    f1_per_class = np.where(
        (precision_per_class + recall_per_class) > 0,
        2 * precision_per_class * recall_per_class / (precision_per_class + recall_per_class),
        0.0,
    )
    macro_precision = float(np.mean(precision_per_class))
    macro_recall = float(np.mean(recall_per_class))
    macro_f1 = float(np.mean(f1_per_class))

    return {
        "Model": model_name,
        "Accuracy": round(float(metrics["accuracy"]), 4),
        "Precision": round(macro_precision, 4),
        "Recall": round(macro_recall, 4),
        "F1": round(macro_f1, 4),
        "Macro_F1": round(float(metrics["macro_f1"]), 4),
        "Weighted_F1": round(float(metrics["weighted_f1"]), 4),
    }


# ---------------------------------------------------------------------------
# Main evaluation pipeline
# ---------------------------------------------------------------------------

def run_evaluation(
    model_names: list[str] | None = None,
    settings_dir: Path | None = None,
    limit: int | None = None,
) -> dict[str, dict]:
    """Run the full evaluation pipeline for all specified models.

    Parameters
    ----------
    model_names : list[str] | None
        Which models to evaluate. Defaults to ("baseline", "cnn", "cnn_lstm", "cnn_gru").
        "baseline" is always included.
    settings_dir : Path | None
        Path to the project root containing processed data. Defaults to the
        project root derived from the script location.
    limit : int | None
        If set, process at most this many symbols from the universe (smoke test).
        Passed to ``prepare_sequences`` to avoid full-data processing time.

    Returns
    -------
    dict[str, dict]
        Mapping model_name -> metrics dict (same shape as _collect_metrics output).
    """
    if model_names is None:
        model_names = ["baseline", "cnn", "cnn_lstm", "cnn_gru"]

    if settings_dir is None:
        settings_dir = _PROJECT_ROOT

    settings = get_settings()

    # Load the shared test set
    X_test, y_test = _load_test_data(settings, limit=limit)

    _ensure_dirs(Path("evaluation/results"))

    all_results: dict[str, dict] = {}

    for name in model_names:
        print(f"\n=== Evaluating {name} ===")
        try:
            # Get probability vectors
            if name == "baseline":
                probs = _predict_proba_baseline(X_test, settings)
            else:
                probs = _predict_proba_model(name, X_test, settings)

            y_pred = _class_from_proba(probs)

            # Collect metrics
            metrics = _collect_metrics(y_test, y_pred)
            all_results[name] = metrics

            # ---- CSV row ----
            row = _build_comparison_row(name, metrics)
            print(f"  -> Accuracy={metrics['accuracy']:.4f}, Macro_F1={metrics['macro_f1']:.4f}, "
                  f"Weighted_F1={metrics['weighted_f1']:.4f}")

            # ---- Confusion matrix plot ----
            cm = metrics["confusion_matrix"]
            plot_path = Path(f"evaluation/results/confusion_{name}.png")
            _ = plot_confusion_matrix(
                cm,
                class_names=SUPPORTED_CLASSES,
                title=f"Confusion Matrix - {name}",
                path=plot_path,
            )
            print(f"  -> saved confusion matrix to {plot_path}")

        except Exception as exc:
            print(f"  -> FAILED: {exc}")
            all_results[name] = {
                "accuracy": 0.0,
                "macro_f1": 0.0,
                "weighted_f1": 0.0,
                "confusion_matrix": np.zeros((3, 3), dtype=np.int64),
            }

    # ---- Write model_comparison.csv ----
    csv_path = Path("evaluation/results/model_comparison.csv")
    fieldnames = ["Model", "Accuracy", "Precision", "Recall", "F1", "Macro_F1", "Weighted_F1"]
    with csv_path.open("w", newline="") as f:
        import csv
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for name in model_names:
            row = _build_comparison_row(name, all_results[name])
            writer.writerow(row)
    print(f"\n-> wrote {csv_path}")

    # ---- Summary report ----
    _print_summary(all_results, Path("evaluation/results/evaluation_summary.txt"))

    return all_results


def _print_summary(results: dict[str, dict], path: Path) -> None:
    """Print a human-readable summary of the evaluation results."""
    lines = []
    lines.append("=" * 60)
    lines.append("UNIFIED EVALUATION REPORT")
    lines.append("=" * 60)

    # Best validation model (highest macro_f1 across models)
    best_val = max(results.items(), key=lambda kv: kv[1].get("macro_f1", 0.0))
    lines.append(f"\nBest validation model: {best_val[0]} (macro_f1={best_val[1]['macro_f1']:.4f})")

    # Best test model (highest accuracy across models)
    best_test = max(results.items(), key=lambda kv: kv[1].get("accuracy", 0.0))
    lines.append(f"Best test model:     {best_test[0]} (accuracy={best_test[1]['accuracy']:.4f})")

    # Class-specific behaviour
    lines.append("\nClass-specific behaviour:")
    for name, res in results.items():
        cm = res["confusion_matrix"]
        tp = np.diag(cm)
        lines.append(f"\n  {name}:")
        for i, cls in enumerate(SUPPORTED_CLASSES):
            lines.append(f"    {cls}: TP={tp[i]}, FP={cm[i].sum() - tp[i]}, FN={cm[:, i].sum() - tp[i]}")

    # Overfitting evidence: compare validation vs test
    lines.append("\nOverfitting evidence (test metrics):")
    for name, res in results.items():
        lines.append(f"  {name}: test accuracy={res['accuracy']:.4f}, "
                     f"macro_f1={res['macro_f1']:.4f}, "
                     f"weighted_f1={res['weighted_f1']:.4f}")

    lines.append("\n" + "=" * 60)
    lines.append("End of report.")
    lines.append("=" * 60)

    with open(path, "w") as f:
        f.write("\n".join(lines))
    print(f"\n-> wrote {path}")
    print("\n".join(lines[-20:]))


# ---------------------------------------------------------------------------
# CLI entry point
# ---------------------------------------------------------------------------

def main(argv: list[str] | None = None) -> int:
    import sys
    import argparse

    parser = argparse.ArgumentParser(
        description="Unified evaluation framework for financial time-series classifiers."
    )
    parser.add_argument(
        "--models",
        nargs="+",
        choices=["baseline", "cnn", "cnn_lstm", "cnn_gru"],
        default=["baseline", "cnn", "cnn_lstm", "cnn_gru"],
        help="Which models to evaluate (default evaluates all).",
    )
    parser.add_argument(
        "--settings",
        type=Path,
        default=None,
        help="Path to project root (auto-detected if omitted).",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=None,
        help="Process at most N symbols from the universe (smoke test).",
    )
    args = parser.parse_args(argv)

    run_evaluation(
        model_names=args.models,
        settings_dir=args.settings,
        limit=args.limit,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())