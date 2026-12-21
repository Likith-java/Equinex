"""Shared training machinery: seeds, logging, dataset preparation, runners.

Turns the acquired raw per-stock CSVs into windowed ``X/y/meta`` tensors with
a chronological split, fits one scaler on training rows only, and trains the
real neural-network classifiers with backpropagation.
"""

from __future__ import annotations

import json
import logging
import random
from argparse import ArgumentParser, Namespace
from dataclasses import dataclass, field, replace
from pathlib import Path

import numpy as np
from sklearn.preprocessing import StandardScaler

from config.config import Settings, ensure_directories
from data.download_data import load_universe
from models import MODEL_NAMES, create_classifier
from preprocessing.cleaning import load_and_clean
from preprocessing.features import build_features
from preprocessing.labels import build_labels
from preprocessing.sequences import SplitData, build_split_sequences, combine, dataset_sizes

logger = logging.getLogger("training.common")


def build_train_parser(prog: str, description: str) -> ArgumentParser:
    """Shared argparse surface for the three training CLIs."""
    parser = ArgumentParser(prog=prog, description=description)
    parser.add_argument("--limit", type=int, default=None, metavar="N",
                        help="train on at most N universe symbols (smoke tests)")
    parser.add_argument("--epochs", type=int, default=None, help=f"override EPOCHS (default from config, {Settings().epochs})")
    parser.add_argument("--batch-size", type=int, default=None, help="override BATCH_SIZE")
    parser.add_argument("--lr", type=float, default=None, help="override LEARNING_RATE")
    parser.add_argument("--seed", type=int, default=None, help="override RANDOM_SEED")
    parser.add_argument("--window", type=int, default=None, help="override WINDOW_SIZE")
    parser.add_argument("--horizon", type=int, default=None, help="override PREDICTION_HORIZON")
    parser.add_argument("--log-level", type=str, default=None, help="DEBUG/INFO/WARNING/ERROR")
    return parser


def settings_from_args(base: Settings, args: Namespace) -> Settings:
    """Apply CLI overrides onto the centralized config (unchanged=default)."""
    return replace(
        base,
        epochs=args.epochs if args.epochs is not None else base.epochs,
        batch_size=args.batch_size if args.batch_size is not None else base.batch_size,
        learning_rate=args.lr if args.lr is not None else base.learning_rate,
        random_seed=args.seed if args.seed is not None else base.random_seed,
        window_size=args.window if args.window is not None else base.window_size,
        prediction_horizon=args.horizon if args.horizon is not None else base.prediction_horizon,
        log_level=args.log_level if args.log_level else base.log_level,
    )


@dataclass
class PreparedDataSet:
    """Result of turning a universe of raw CSVs into windowed folds."""

    combined: dict[str, SplitData]                 # train/validation/test across all stocks
    per_stock: dict[str, dict[str, SplitData]]     # symbol -> per-fold windows
    skipped: list[str] = field(default_factory=list)      # no raw file found
    failed: dict[str, str] = field(default_factory=dict)  # symbol -> error message
    n_features: int = 0
    class_distribution: dict[str, dict[str, int]] = field(default_factory=dict)

    @property
    def folds(self) -> dict[str, SplitData]:
        return self.combined

    @property
    def symbols_processed(self) -> int:
        return len(self.per_stock)

    @property
    def n_train(self) -> int:
        return self.combined.get("train", SplitData(np.empty((0, 0, 0)), np.empty(0))).n_samples

    @property
    def n_val(self) -> int:
        return self.combined.get("validation", SplitData(np.empty((0, 0, 0)), np.empty(0))).n_samples

    @property
    def n_test(self) -> int:
        return self.combined.get("test", SplitData(np.empty((0, 0, 0)), np.empty(0))).n_samples

    def log_summary(self) -> None:
        sizes = dataset_sizes(self.per_stock.values())
        logger.info("dataset sizes (samples): %s", {k: v["samples"] for k, v in sizes.items()})
        logger.info("skipped (no raw): %s", self.skipped)
        logger.info("failed stocks: %s", self.failed)
        logger.info("feature depth: %d channels", self.n_features)


def setup_seed(seed: int) -> None:
    """Reseed every stochastic component for a reproducible training run."""
    random.seed(seed)
    np.random.seed(seed)
    try:  # optional; torch may not be installed in this repo layer yet
        import torch  # type: ignore

        torch.manual_seed(seed)
        if torch.cuda.is_available():  # type: ignore[attr-defined]
            torch.cuda.manual_seed_all(seed)  # type: ignore[attr-defined]
    except ImportError:
        logger.debug("PyTorch not installed; NumPy/Python seeds set only.")
    logger.info("deterministic seed set: %d", seed)


def configure_logging(level: str = "INFO", log_file: str | Path | None = None) -> logging.Logger:
    """One logging setup for every CLI (console, optional file)."""
    root = logging.getLogger()
    root.handlers.clear()
    root.setLevel(getattr(logging, level.upper(), logging.INFO))
    fmt = logging.Formatter("%(asctime)s %(levelname)-7s %(name)s: %(message)s", datefmt="%H:%M:%S")
    console = logging.StreamHandler()
    console.setFormatter(fmt)
    root.addHandler(console)
    if log_file:
        Path(log_file).parent.mkdir(parents=True, exist_ok=True)
        fh = logging.FileHandler(log_file, encoding="utf-8")
        fh.setFormatter(fmt)
        root.addHandler(fh)
    return root


def prepare_sequences(
    settings: Settings,
    symbols: list[str] | None = None,
    limit: int | None = None,
    drop_nan: bool = True,
    stride: int = 1,
) -> PreparedDataSet:
    """Build windowed, chronologically-split train/validation/test tensors.

    Iterates one stock at a time (the cross-stock rule); every window is
    generated inside its own stock and fold.  Missing raw files or cleaning
    failures are recorded, never able to abort the run.

    Args:
        settings: config carrying window/horizon/ratios/feature columns/raw dir.
        symbols: optional explicit symbol list; defaults to the universe CSV.
        limit: process at most ``limit`` symbols (smoke tests).
        drop_nan: drop windows containing NaN feature cells (default True).
        stride: window start spacing.

    Returns:
        :class:`PreparedDataSet` with the combined folds ready for training.
    """
    entries = load_universe(settings.universe_path) if symbols is None else [
        type("E", (), {"symbol": s})() for s in symbols
    ]
    if limit is not None:
        entries = entries[:limit]

    per_stock: dict[str, dict[str, SplitData]] = {}
    skipped: list[str] = []
    failed: dict[str, str] = {}
    n_features = len(settings.feature_columns)

    for entry in entries:
        symbol = getattr(entry, "symbol", entry)
        path = settings.raw_dir / f"{symbol}.csv"
        if not path.exists():
            skipped.append(symbol)
            logger.warning("%s: raw file missing, skipped", symbol)
            continue
        try:
            cleaned, _ = load_and_clean(path, symbol, settings)
            featured = build_features(cleaned, settings)
            labelled = build_labels(featured, settings)
            split = build_split_sequences(
                labelled, symbol, settings, drop_nan=drop_nan, stride=stride
            )
        except Exception as exc:
            failed[symbol] = f"{type(exc).__name__}: {exc}"
            logger.exception("%s: preprocessing failed", symbol)
            continue
        per_stock[symbol] = split

    combined = combine(per_stock.values())
    # class distribution across usable combined folds (label alignment check)
    class_distribution: dict[str, dict[str, int]] = {}
    for fold, data in combined.items():
        counts = {name: 0 for name in settings.class_names}
        for label in data.y:
            counts[settings.class_names[int(label)]] += 1
        class_distribution[fold] = counts

    dataset = PreparedDataSet(
        combined=combined,
        per_stock=per_stock,
        skipped=skipped,
        failed=failed,
        n_features=n_features,
        class_distribution=class_distribution,
    )
    dataset.log_summary()
    return dataset


def prepare_training_data(
    settings: Settings,
    limit: int | None = None,
    stride: int | None = None,
) -> tuple[dict[str, np.ndarray], dict[str, np.ndarray], StandardScaler, "PreparedDataSet"]:
    """Build windowed folds and fit ONE scaler on training rows only."""
    dataset = prepare_sequences(
        settings, limit=limit, stride=stride or settings.train_stride
    )
    folds = dataset.combined
    if "train" not in folds or not len(folds["train"].X):
        raise ValueError("no training windows were produced")

    train_flat = folds["train"].X.reshape(-1, folds["train"].X.shape[-1])
    scaler = StandardScaler().fit(train_flat)

    X: dict[str, np.ndarray] = {}
    y: dict[str, np.ndarray] = {}
    for name, split in folds.items():
        flat = split.X.reshape(-1, split.X.shape[-1])
        X[name] = scaler.transform(flat).reshape(split.X.shape).astype(np.float32)
        y[name] = split.y.astype(np.int64)
    return X, y, scaler, dataset


def save_config_snapshot(settings: Settings, path: str | Path) -> None:
    """Write the exact config a training run used (reproducibility audit)."""
    payload = {
        "dataset_version": settings.dataset_version,
        "window_size": settings.window_size,
        "prediction_horizon": settings.prediction_horizon,
        "up_threshold": settings.up_threshold,
        "down_threshold": settings.down_threshold,
        "train_ratio": settings.train_ratio,
        "validation_ratio": settings.validation_ratio,
        "test_ratio": settings.test_ratio,
        "batch_size": settings.batch_size,
        "epochs": settings.epochs,
        "learning_rate": settings.learning_rate,
        "random_seed": settings.random_seed,
        "model_weights": settings.model_weights,
        "feature_columns": list(settings.feature_columns),
        "class_names": list(settings.class_names),
        "price_mode": settings.price_mode,
    }
    Path(path).write_text(json.dumps(payload, indent=2), encoding="utf-8")


def train(
    model_name: str,
    settings: Settings,
    limit: int | None = None,
    *,
    prepared: tuple[dict[str, np.ndarray], dict[str, np.ndarray], StandardScaler, "PreparedDataSet"] | None = None,
    output_dir: Path | None = None,
) -> object:
    """Train one architecture on real windowed data and return the model.

    ``prepared`` lets a multi-model run reuse one scaler/dataset; otherwise the
    data is prepared here.  ``output_dir`` persists learned weights when given.
    The training history is attached to the returned model as ``history_``.
    """
    if model_name not in MODEL_NAMES:
        raise ValueError(f"unknown model {model_name!r}; expected {MODEL_NAMES}")
    ensure_directories(settings)
    setup_seed(settings.random_seed)

    if prepared is None:
        prepared = prepare_training_data(settings, limit=limit)
    X, y, scaler, dataset = prepared

    save_config_snapshot(settings, settings.processed_dir / f"train_config_{model_name}.json")
    model = create_classifier(model_name, settings)
    logger.info("training %s on %d windows ...", model_name, len(X["train"]))
    history = model.fit(
        X["train"],
        y["train"],
        X.get("validation"),
        y.get("validation"),
    )
    model.history_ = history

    if output_dir is not None:
        output_dir.mkdir(parents=True, exist_ok=True)
        model.save(output_dir / f"{model_name}_model.pt")
    logger.info("finished training %s", model_name)
    return model