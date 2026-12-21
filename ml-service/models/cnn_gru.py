"""CNN-GRU hybrid classifier for per-stock time windows.

Input -> Conv1D stack -> GRU -> dense softmax.  Every parameter is learned
from the chronological training split and restored from a saved artifact.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np

from config.config import Settings
from models.base import BaseSequenceClassifier
from models.torch_architectures import (
    CNNGRUNet,
    load_bundle,
    predict_proba_module,
    save_bundle,
    train_module,
)


class CNNGRU(BaseSequenceClassifier):
    """Real, trainable CNN-GRU (PyTorch CPU backend)."""

    name = "cnn_gru"

    def __init__(
        self,
        settings: Settings,
        *,
        conv_filters: tuple[int, ...] | None = None,
        kernel_size: int | None = None,
        pool_size: int | None = None,
        gru_units: int | None = None,
        dropout: float | None = None,
    ) -> None:
        super().__init__(settings)
        self.window_size = settings.window_size
        self.feature_columns = list(settings.feature_columns)
        self.conv_filters = tuple(conv_filters or (32, 64))
        self.kernel_size = int(kernel_size or 5)
        self.pool_size = int(pool_size or 2)
        self.gru_units = int(gru_units or 64)
        self.dropout = float(dropout if dropout is not None else 0.3)
        self._net: CNNGRUNet | None = None

    def build(self) -> CNNGRUNet:
        self._net = CNNGRUNet(
            n_features=len(self.feature_columns),
            conv_filters=self.conv_filters,
            kernel_size=self.kernel_size,
            pool_size=self.pool_size,
            gru_units=self.gru_units,
            dropout=self.dropout,
            n_classes=len(self.settings.class_names),
        )
        return self._net

    def fit(
        self,
        X_train: np.ndarray,
        y_train: np.ndarray,
        X_val: np.ndarray | None = None,
        y_val: np.ndarray | None = None,
    ) -> dict[str, list[float | None]]:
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
                "arch": "cnn_gru",
                "conv_filters": list(self.conv_filters),
                "kernel_size": self.kernel_size,
                "pool_size": self.pool_size,
                "gru_units": self.gru_units,
                "dropout": self.dropout,
                "input_shape": list(self.input_shape),
                "n_classes": len(self.settings.class_names),
            },
        )

    @classmethod
    def load(cls, path: str | Path, settings: Settings) -> "CNNGRU":
        bundle = load_bundle(path)
        config = bundle["config"]
        model = cls(
            settings,
            conv_filters=tuple(config["conv_filters"]),
            kernel_size=int(config["kernel_size"]),
            pool_size=int(config["pool_size"]),
            gru_units=int(config["gru_units"]),
            dropout=float(config["dropout"]),
        )
        model.build()
        model._net.load_state_dict(bundle["state_dict"])
        model._net.eval()
        return model


__all__ = ["CNNGRU"]
