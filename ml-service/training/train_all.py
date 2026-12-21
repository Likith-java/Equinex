"""Train all three classifiers on the full real historical universe.

Usage::

    python -m training.train_all                 # all 260 symbols
    python -m training.train_all --limit 20      # smoke run

Writes genuinely trained weights and the training-only scaler to
``inference/artifacts/`` together with a metadata/provenance record.  No
placeholder or synthetic artifact is ever produced here.
"""

from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import joblib

from config.config import get_settings
from inference.artifacts import ARTIFACTS_DIR
from models import MODEL_NAMES
from models.torch_architectures import evaluate_module
from training.common import (
    build_train_parser,
    dataset_sizes,
    prepare_training_data,
    settings_from_args,
    setup_seed,
    train,
)


def train_all(limit: int | None = None, settings=None) -> dict:
    """Run the real training pipeline and return a provenance dictionary."""
    if settings is None:
        settings = get_settings()
    setup_seed(settings.random_seed)

    print("Preparing windowed folds from real historical CSVs ...", flush=True)
    X, y, scaler, dataset = prepare_training_data(settings, limit=limit)
    sizes = dataset_sizes(dataset.per_stock.values())
    print(f"Prepared folds: {sizes}", flush=True)

    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(scaler, ARTIFACTS_DIR / "scaler.joblib")

    results: dict[str, dict] = {}
    for name in MODEL_NAMES:
        print(f"Training {name} ...", flush=True)
        model = train(name, settings, prepared=(X, y, scaler, dataset), output_dir=ARTIFACTS_DIR)
        val_loss, val_accuracy = evaluate_module(model._net, X["validation"], y["validation"])
        test_loss, test_accuracy = evaluate_module(model._net, X["test"], y["test"])
        history = getattr(model, "history_", {})
        results[name] = {
            "val_loss": round(float(val_loss), 4),
            "val_accuracy": round(float(val_accuracy), 4),
            "test_loss": round(float(test_loss), 4),
            "test_accuracy": round(float(test_accuracy), 4),
            "final_train_loss": history["loss"][-1] if history.get("loss") else None,
        }
        print(
            f"  {name}: val_acc={val_accuracy:.4f} test_acc={test_accuracy:.4f}",
            flush=True,
        )

    metadata = {
        "created_at_utc": datetime.now(timezone.utc).isoformat(),
        "dataset_version": settings.dataset_version,
        "data_source": settings.data_source,
        "symbols_processed": dataset.symbols_processed,
        "symbols_skipped": len(dataset.skipped),
        "symbols_failed": len(dataset.failed),
        "window_size": settings.window_size,
        "train_stride": settings.train_stride,
        "feature_columns": list(settings.feature_columns),
        "class_names": list(settings.class_names),
        "epochs": settings.epochs,
        "batch_size": settings.batch_size,
        "learning_rate": settings.learning_rate,
        "random_seed": settings.random_seed,
        "fold_sizes": {fold: int(len(values)) for fold, values in y.items()},
        "class_distribution": dataset.class_distribution,
        "models": results,
    }
    (ARTIFACTS_DIR / "training_metadata.json").write_text(
        json.dumps(metadata, indent=2), encoding="utf-8"
    )
    print(f"Trained artifacts written to {ARTIFACTS_DIR}", flush=True)
    return metadata


def train_one(model_name: str, limit: int | None = None, settings=None) -> object:
    """Train one architecture and persist its weights plus the fitted scaler."""
    from config.config import get_settings

    if settings is None:
        settings = get_settings()
    setup_seed(settings.random_seed)
    prepared = prepare_training_data(settings, limit=limit)
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(prepared[2], ARTIFACTS_DIR / "scaler.joblib")
    return train(model_name, settings, prepared=prepared, output_dir=ARTIFACTS_DIR)


def main(argv: list[str] | None = None) -> int:
    parser = build_train_parser("train_all", "Train all models on the full real universe")
    args = parser.parse_args(argv)
    settings = settings_from_args(get_settings(), args)
    train_all(limit=args.limit, settings=settings)
    return 0


if __name__ == "__main__":
    sys.exit(main())
