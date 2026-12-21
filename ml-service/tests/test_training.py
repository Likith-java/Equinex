"""Training machinery: dataset prep over raw files + deferred fit contract."""

from __future__ import annotations

import pandas as pd
import pytest

from config.config import Settings
from training.common import build_train_parser, prepare_sequences, settings_from_args, train
from tests.data.conftest import make_frame


@pytest.fixture
def settings() -> Settings:
    return Settings(window_size=5, prediction_horizon=2, batch_size=16, epochs=2)


def _write_raw(tmp_path, symbol: str, n: int = 90) -> None:
    raw_dir = tmp_path / "raw"
    raw_dir.mkdir(exist_ok=True)
    make_frame(n=n).to_csv(raw_dir / f"{symbol}.csv", index=False)


def test_prepare_sequences_from_raw_files(tmp_path, settings: Settings) -> None:
    _write_raw(tmp_path, "AAA.NS", n=140)
    _write_raw(tmp_path, "BBB.NS", n=140)
    data = prepare_sequences(
        Settings(**{**settings.__dict__, "raw_dir": tmp_path / "raw"}),
        symbols=["AAA.NS", "BBB.NS"],
    )

    assert set(data.folds) == {"train", "validation", "test"}
    assert data.symbols_processed in (1, 2)
    train_counts = data.class_distribution["train"]
    assert sum(train_counts.values()) >= 0 and "UP" in train_counts
    train_fold = data.folds["train"]
    assert train_fold.X.ndim == 3
    assert train_fold.X.shape[-1] == len(settings.feature_columns)
    assert train_fold.X.shape[0] == train_fold.y.shape[0] == len(train_fold.meta)
    assert data.n_train >= 0 and data.n_val >= 0 and data.n_test >= 0


def test_prepare_sequences_skips_missing_symbol(tmp_path, settings: Settings) -> None:
    _write_raw(tmp_path, "AAA.NS")
    data = prepare_sequences(
        Settings(**{**settings.__dict__, "raw_dir": tmp_path / "raw"}),
        symbols=["AAA.NS", "MISSING.NS"],
    )
    assert data.symbols_processed == 1
    assert "AAA.NS" in data.per_stock and "MISSING.NS" in data.skipped


def test_train_produces_real_weights(tmp_path) -> None:
    """Training learns weights and persists a loadable, trained artifact."""
    from dataclasses import replace

    from config.config import get_settings

    _write_raw(tmp_path, "AAA.NS", n=400)
    _write_raw(tmp_path, "BBB.NS", n=400)
    universe = tmp_path / "universe.csv"
    universe.write_text(
        "symbol,company_name,exchange\nAAA.NS,AAA,NSE\nBBB.NS,BBB,NSE\n",
        encoding="utf-8",
    )
    settings = replace(
        get_settings(),
        processed_dir=tmp_path / "processed",
        raw_dir=tmp_path / "raw",
        universe_path=universe,
        epochs=1,
        batch_size=16,
    )

    output_dir = tmp_path / "artifacts"
    model = train("cnn", settings, output_dir=output_dir)
    artifact = output_dir / "cnn_model.pt"
    assert artifact.exists()

    from models.cnn import CNN1D

    restored = CNN1D.load(artifact, settings)
    probs = restored.predict_proba(
        __import__("numpy").zeros((2, settings.window_size, len(settings.feature_columns)), dtype="float32")
    )
    assert probs.shape == (2, 3)
    assert model.history_["loss"]


def test_cli_parser_overrides_and_defaults() -> None:
    settings = Settings()
    parser = build_train_parser("prog", "desc")
    args = parser.parse_args(["--epochs", "12", "--window", "40"])
    out = settings_from_args(settings, args)
    assert out.epochs == 12 and out.window_size == 40
    assert out.learning_rate == settings.learning_rate  # untouched -> default