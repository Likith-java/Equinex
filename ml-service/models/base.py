"""Shared interface for the three sequence classifiers.

Every concrete model (CNN1D, CNNLSTM, CNNGRU) implements:

* ``signature``  — the input/class contract (window size, feature count,
  class names) built from :class:`config.config.Settings`.
* ``build``      — instantiate the compiled network with a fresh random
  initialisation (weights become meaningful only after ``fit`` or ``load``).
* ``fit``        — train on ``(X_train, y_train)`` with (X_val, y_val).
* ``predict_proba`` — return per-sample probability vectors shaped
  ``(n_samples, 3)`` aligned to ``SUPPORTED_CLASSES``.
* ``save``/``load`` — persist/restore weights under ``saved_models``.

The API and ensemble only depend on this interface, never on the concrete
backends, so swapping/fixing one architecture does not ripple.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from config.config import SUPPORTED_CLASSES, Settings


@dataclass
class ModelSignature:
    """Input/output contract every sequence classifier honours."""

    n_classes: int = len(SUPPORTED_CLASSES)
    window_size: int = 30          # bars per sample (WINDOW_SIZE)
    n_features: int = 16           # channels per bar (len(FEATURE_COLUMNS))
    class_names: tuple[str, ...] = SUPPORTED_CLASSES

    @property
    def input_shape(self) -> tuple[int, int, int]:
        """(window_size, n_features) as the models consume a sample."""
        return (self.window_size, self.n_features)


class BaseSequenceClassifier(ABC):
    """Abstract contract for all time-series sequence classifiers."""

    name: str = "base"

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.signature = ModelSignature(
            n_classes=len(settings.class_names),
            window_size=settings.window_size,
            n_features=len(settings.feature_columns),
            class_names=settings.class_names,
        )

    @property
    def input_shape(self) -> tuple[int, int, int]:
        return self.signature.input_shape

    @abstractmethod
    def build(self) -> object:
        """Construct and return the underlying compiled network."""

    @abstractmethod
    def fit(
        self,
        X_train: np.ndarray,
        y_train: np.ndarray,
        X_val: np.ndarray | None = None,
        y_val: np.ndarray | None = None,
    ) -> dict[str, list[float]]:
        """Train and return the training history (loss/metrics over epochs)."""

    @abstractmethod
    def predict_proba(self, X: np.ndarray) -> np.ndarray:
        """Return shape ``(n_samples, 3)`` probabilities; rows sum to 1."""

    @abstractmethod
    def save(self, path: str | Path) -> None:
        """Persist trained weights to ``path``."""

    @classmethod
    @abstractmethod
    def load(cls, path: str | Path, settings: Settings) -> "BaseSequenceClassifier":
        """Restore a trained model from ``path``."""