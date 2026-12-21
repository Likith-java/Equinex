"""1D CNN classifier for the three-class target (UP / DOWN / SIDEWAYS).

Input ``(batch, window, features)`` -> stacked Conv1D blocks -> global average
pooling -> dense softmax.  All weights are learned from data by backpropagation
and restored from the saved artifact at inference time.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np

from config.config import Settings
from models.torch_architectures import (
    CNN1DNet,
    load_bundle,
    predict_proba_module,
    save_bundle,
    train_module,
)


class CNN1D:
    """Real, trainable 1D CNN (PyTorch CPU backend)."""

    name = "cnn"

    def __init__(
        self,
        settings: Settings,
        *,
        filters: tuple[int, ...] | None = None,
        kernel_size: int | None = None,
        pool_size: int | None = None,
        dropout: float | None = None,
    ) -> None:
        self.settings = settings
        self.n_classes = len(settings.class_names)
        self.window_size = settings.window_size
        self.feature_columns = list(settings.feature_columns)
        self.filters = tuple(filters or (32, 64))
        self.kernel_size = int(kernel_size or 5)
        self.pool_size = int(pool_size or 2)
        self.dropout = float(dropout if dropout is not None else 0.3)
        self._net: CNN1DNet | None = None

    @property
    def input_shape(self) -> tuple[int, int]:
        return (self.window_size, len(self.feature_columns))

    def build(self) -> CNN1DNet:
        """Construct the network with randomly initialised (untrained) weights."""
        self._net = CNN1DNet(
            n_features=len(self.feature_columns),
            filters=self.filters,
            kernel_size=self.kernel_size,
            pool_size=self.pool_size,
            dropout=self.dropout,
            n_classes=self.n_classes,
        )
        return self._net

    def fit(
        self,
        X_train: np.ndarray,
        y_train: np.ndarray,
        X_val: np.ndarray | None = None,
        y_val: np.ndarray | None = None,
    ) -> dict[str, list[float | None]]:
        """Train the CNN on real windowed samples."""
        if self._net is None:
            self.build()
        return train_module(
            self._net,
            X_train,
            y_train,
            X_val,
            y_val,
            epochs=int(self.settings.epochs),
            batch_size=int(self.settings.batch_size),
            learning_rate=float(self.settings.learning_rate),
            seed=int(self.settings.random_seed),
        )

    def predict_proba(self, X: np.ndarray) -> np.ndarray:
        """Return ``(n_samples, 3)`` probabilities from the learned weights."""
        if self._net is None:
            raise RuntimeError("Model has not been built or loaded")
        return predict_proba_module(self._net, X)

    def save(self, path: str | Path) -> None:
        if self._net is None:
            raise RuntimeError("Cannot save an unbuilt model")
        save_bundle(
            path,
            self._net,
            {
                "arch": "cnn",
                "filters": list(self.filters),
                "kernel_size": self.kernel_size,
                "pool_size": self.pool_size,
                "dropout": self.dropout,
                "input_shape": list(self.input_shape),
                "n_classes": self.n_classes,
            },
        )

    @classmethod
    def load(cls, path: str | Path, settings: Settings) -> "CNN1D":
        """Restore a trained CNN from its weight bundle."""
        bundle = load_bundle(path)
        config = bundle["config"]
        model = cls(
            settings,
            filters=tuple(config["filters"]),
            kernel_size=int(config["kernel_size"]),
            pool_size=int(config["pool_size"]),
            dropout=float(config["dropout"]),
        )
        model.build()
        model._net.load_state_dict(bundle["state_dict"])
        model._net.eval()
        return model


__all__ = ["CNN1D"]
