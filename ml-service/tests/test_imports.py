"""Import verification for every module in the Phase-B tree.

Runs before anything else so a broken import fails the whole suite loudly
instead of surfacing halfway through unrelated tests.
"""

from __future__ import annotations

import importlib

MODULES = [
    "config",
    "config.config",
    "preprocessing",
    "preprocessing.cleaning",
    "preprocessing.features",
    "preprocessing.labels",
    "preprocessing.sequences",
    "models",
    "models.base",
    "models.cnn",
    "models.cnn_lstm",
    "models.cnn_gru",
    "models.ensemble",
    "training",
    "training.common",
    "training.train_cnn",
    "training.train_cnn_lstm",
    "training.train_cnn_gru",
    "evaluation",
    "evaluation.metrics",
    "evaluation.plots",
    "risk",
    "risk.risk_engine",
    "explanation",
    "explanation.explanation_engine",
    "api",
    "api.main",
]


def test_all_modules_import() -> None:
    failed = []
    for name in MODULES:
        try:
            importlib.import_module(name)
        except Exception as exc:  # noqa: BLE001 - report every failure
            failed.append(f"{name}: {type(exc).__name__}: {exc}")
    assert not failed, "module import failures:\n" + "\n".join(failed)