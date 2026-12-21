"""Deterministic ensemble combination for the three-class classifiers.

The ensemble layer is deliberately independent of any deep-learning backend.
It takes the per-model probability vectors produced by
:meth:`predict_proba`, validates/normalises them, combines them with either
equal weights or caller-supplied weights, and returns a single structured
prediction.

Class order is always ``("UP", "DOWN", "SIDEWAYS")`` — the same order used by
``config.config.SUPPORTED_CLASSES`` and every classifier's softmax head.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Mapping

import numpy as np

MODEL_NAMES: tuple[str, str, str] = ("cnn", "cnn_lstm", "cnn_gru")
CLASS_NAMES: tuple[str, str, str] = ("UP", "DOWN", "SIDEWAYS")


@dataclass(frozen=True)
class EnsemblePrediction:
    """Result of combining several models' probability vectors.

    Attributes
    ----------
    probabilities
        A length-3 vector ``[P(UP), P(DOWN), P(SIDEWAYS)]`` summing to 1.
    predicted_class
        The class label with the highest combined probability.
    confidence
        The combined probability assigned to ``predicted_class``.
    """

    probabilities: np.ndarray
    predicted_class: str
    confidence: float


# ---------------------------------------------------------------------------
# Validation / normalisation helpers
# ---------------------------------------------------------------------------

def _validate_and_normalize_proba(probs: np.ndarray) -> np.ndarray:
    """Clip negatives and row-normalise a probability matrix.

    Accepts either a 1-D vector (treated as a single row) or a 2-D matrix of
    shape ``(n_samples, n_classes)``.  All-zero rows become a uniform
    distribution so downstream math never divides by zero.
    """
    arr = np.asarray(probs, dtype=float)
    if arr.ndim == 1:
        arr = arr.reshape(1, -1)
    if arr.ndim != 2:
        raise ValueError("probability input must be a 1-D or 2-D array")

    clipped = np.clip(arr, 0.0, None)
    sums = clipped.sum(axis=1, keepdims=True)
    normalised = np.divide(
        clipped, sums, out=np.zeros_like(clipped), where=sums != 0.0
    )
    empty_rows = (sums[:, 0] == 0.0)
    if empty_rows.any():
        n_classes = clipped.shape[1]
        normalised[empty_rows] = 1.0 / n_classes
    return normalised


def _validate_weights(weights: Any) -> np.ndarray:
    """Validate weights (non-negative) and normalise them to sum to 1."""
    arr = np.asarray(weights, dtype=float).reshape(-1)
    if arr.size == 0:
        raise ValueError("at least one weight is required")
    if np.any(arr < 0):
        raise ValueError("weights must be non-negative")
    total = float(arr.sum())
    if total <= 0.0:
        arr = np.ones_like(arr)
        total = float(arr.sum())
    return arr / total


# ---------------------------------------------------------------------------
# Weight builders
# ---------------------------------------------------------------------------

def weights_equal() -> np.ndarray:
    """Return equal weights for the three registered models."""
    return np.full(len(MODEL_NAMES), 1.0 / len(MODEL_NAMES), dtype=float)


def weights_from_dict(weights: Mapping[str, float]) -> np.ndarray:
    """Return weights ordered by ``MODEL_NAMES``; missing names get weight 0."""
    return _validate_weights([float(weights.get(name, 0.0)) for name in MODEL_NAMES])


def weights_from_validation_histories(
    histories: Mapping[str, Mapping[str, Any]] | None,
    mode: str = "best_val_accuracy",
) -> np.ndarray:
    """Derive weights from validation histories.

    Uses the best recorded accuracy per model.  ``None`` or all-zero scores
    fall back to equal weights.
    """
    if not histories:
        return weights_equal()

    scores: list[float] = []
    for name in MODEL_NAMES:
        history = histories.get(name) or {}
        accuracy = history.get("accuracy") or history.get("val_accuracy") or []
        try:
            values = [float(v) for v in accuracy]
        except (TypeError, ValueError):
            values = []
        scores.append(max(values) if values else 0.0)

    if sum(scores) <= 0.0:
        return weights_equal()
    return _validate_weights(scores)


# ---------------------------------------------------------------------------
# Probability combination
# ---------------------------------------------------------------------------

def combine_probabilities(
    vectors: Mapping[str, np.ndarray],
    weights: Mapping[str, float] | None = None,
) -> EnsemblePrediction:
    """Combine named probability vectors into one :class:`EnsemblePrediction`.

    Parameters
    ----------
    vectors
        Mapping ``model_name -> [P(UP), P(DOWN), P(SIDEWAYS)]``.  Each vector
        must contain exactly three probabilities that sum to 1.
    weights
        Optional per-model weights.  Models absent from ``weights`` receive a
        weight of 0.  When omitted, all vectors are weighted equally.
    """
    if not vectors:
        raise ValueError("combine_probabilities requires at least one probability vector")

    names = list(vectors)
    probs: list[np.ndarray] = []
    for name in names:
        vec = np.asarray(vectors[name], dtype=float).reshape(-1)
        if vec.size != len(CLASS_NAMES):
            raise ValueError(
                f"{name}: probability vector must have {len(CLASS_NAMES)} entries"
            )
        if not np.isclose(float(vec.sum()), 1.0, atol=1e-6):
            raise ValueError(f"{name}: probabilities must sum to 1")
        probs.append(vec)

    if weights is None:
        w = np.full(len(names), 1.0 / len(names), dtype=float)
    else:
        selected = [float(weights.get(name, 0.0)) for name in names]
        if all(value == 0.0 for value in selected):
            raise ValueError("no ensemble weight provided for any supplied model")
        w = _validate_weights(selected)

    combined = np.zeros(len(CLASS_NAMES), dtype=float)
    for weight, vector in zip(w, probs):
        combined += weight * vector
    combined = combined / combined.sum()

    idx = int(combined.argmax())
    return EnsemblePrediction(
        probabilities=combined,
        predicted_class=CLASS_NAMES[idx],
        confidence=float(combined[idx]),
    )


def ensemble_predict(
    X: np.ndarray,
    *,
    model_cnn: Any,
    model_cnn_lstm: Any,
    model_cnn_gru: Any,
    weight_mode: str = "equal",
    weights: Any = None,
    val_histories: Mapping[str, Mapping[str, Any]] | None = None,
) -> dict[str, Any]:
    """Run all three models on ``X`` and combine their probabilities.

    Returns a dict with exactly the keys ``trend`` (class index),
    ``confidence``, ``ensemble_probabilities``, ``individual_model_predictions``
    and ``model_weights``.
    """
    models = {
        "cnn": model_cnn,
        "cnn_lstm": model_cnn_lstm,
        "cnn_gru": model_cnn_gru,
    }

    individual: dict[str, np.ndarray] = {}
    for name, model in models.items():
        if model is None:
            continue
        proba = np.asarray(model.predict_proba(X), dtype=float)
        individual[name] = _validate_and_normalize_proba(proba)

    if not individual:
        raise ValueError("no models available for ensemble prediction")

    if weights is not None:
        w = _validate_weights(weights)
    elif weight_mode == "from_validation":
        w = weights_from_validation_histories(val_histories)
    elif weight_mode == "equal":
        w = weights_equal()
    else:
        raise ValueError(f"unknown ensemble weight_mode {weight_mode!r}")

    combined = np.zeros(len(CLASS_NAMES), dtype=float)
    for weight, name in zip(w, MODEL_NAMES):
        if name in individual:
            combined += weight * individual[name][0]
    combined = combined / combined.sum()

    idx = int(combined.argmax())
    return {
        "trend": idx,
        "confidence": float(combined[idx]),
        "ensemble_probabilities": combined,
        "individual_model_predictions": individual,
        "model_weights": w,
    }


# ---------------------------------------------------------------------------
# Stateful ensemble object
# ---------------------------------------------------------------------------

class Ensemble:
    """Small stateful wrapper around :func:`combine_probabilities`.

    Models are attached by name via :meth:`add_model` and combined by
    :meth:`predict`.  Fitting/saving are intentionally deferred to the
    deep-learning stage.
    """

    def __init__(self, settings: Any = None, weights: Mapping[str, float] | None = None) -> None:
        self.settings = settings
        configured = weights
        if configured is None and settings is not None:
            configured = getattr(settings, "model_weights", None)
        self.weights: dict[str, float] = dict(configured) if configured else {}
        self._models: dict[str, Any] = {}

    @property
    def attached(self) -> tuple[str, ...]:
        """Names of the attached models, in stable alphabetical order."""
        return tuple(sorted(self._models))

    def add_model(self, name: str, model: Any) -> "Ensemble":
        if name not in MODEL_NAMES:
            raise ValueError(f"unknown model {name!r}; expected one of {MODEL_NAMES}")
        self._models[name] = model
        return self

    def predict(self, X: np.ndarray) -> EnsemblePrediction:
        if not self._models:
            raise RuntimeError("no attached models")
        vectors = {
            name: np.asarray(model.predict_proba(X), dtype=float).reshape(-1)
            for name, model in self._models.items()
        }
        applicable = {
            name: self.weights[name]
            for name in vectors
            if name in self.weights
        }
        return combine_probabilities(vectors, weights=applicable or None)

    def fit(self, *args: Any, **kwargs: Any) -> None:
        raise NotImplementedError("Ensemble.fit is deferred to the deep-learning stage")

    def save(self, *args: Any, **kwargs: Any) -> None:
        raise NotImplementedError("Ensemble.save is deferred to the deep-learning stage")


__all__ = [
    "CLASS_NAMES",
    "MODEL_NAMES",
    "Ensemble",
    "EnsemblePrediction",
    "combine_probabilities",
    "ensemble_predict",
    "weights_equal",
    "weights_from_dict",
    "weights_from_validation_histories",
]
