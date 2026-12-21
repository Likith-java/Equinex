"""Unit tests for models.ensemble with manually calculated probability vectors."""

from __future__ import annotations

import numpy as np
import pytest

from models.ensemble import (
    weights_equal,
    _validate_and_normalize_proba,
    _validate_weights,
    weights_from_dict,
    weights_from_validation_histories,
    ensemble_predict,
)
from models.cnn import CNN1D
from models.cnn_lstm import CNNLSTM
from models.cnn_gru import CNNGRU


# ---------------------------------------------------------------------------
# Helper: construct dummy models that return fixed probabilities
# ---------------------------------------------------------------------------

class _DummyCNN1D(CNN1D):
    """CNN1D subclass whose predict_proba returns a constant matrix."""

    def __init__(self, fixed_probs: np.ndarray):
        super().__init__(__import__("config.config").get_settings())
        self._fixed_probs = fixed_probs

    def predict_proba(self, X: np.ndarray) -> np.ndarray:
        return self._fixed_probs.copy()


class _DummyCNNLSTM(CNNLSTM):
    """CNNLSTM subclass whose predict_proba returns a constant matrix."""

    def __init__(self, fixed_probs: np.ndarray):
        super().__init__(__import__("config.config").get_settings())
        self._fixed_probs = fixed_probs

    def predict_proba(self, X: np.ndarray) -> np.ndarray:
        return self._fixed_probs.copy()


class _DummyCNNGRU(CNNGRU):
    """CNNGRU subclass whose predict_proba returns a constant matrix."""

    def __init__(self, fixed_probs: np.ndarray):
        super().__init__(__import__("config.config").get_settings())
        self._fixed_probs = fixed_probs

    def predict_proba(self, X: np.ndarray) -> np.ndarray:
        return self._fixed_probs.copy()


# ---------------------------------------------------------------------------
# _validate_and_normalize_proba
# ---------------------------------------------------------------------------

def test_validate_and_normalize_valid():
    """Valid probabilities (already sum to 1) pass through unchanged."""
    probs = np.array([[0.2, 0.3, 0.5], [0.1, 0.8, 0.1]])
    result = _validate_and_normalize_proba(probs)
    assert np.allclose(result, probs)


def test_validate_and_normalize_negative():
    """Negative values are clipped to zero then re-normalized."""
    probs = np.array([[0.5, -0.1, 0.6], [0.2, 0.3, -0.1]])
    result = _validate_and_normalize_proba(probs)
    assert np.all(result >= 0)
    # Check row-normalization (approximately)
    for i in range(result.shape[0]):
        assert abs(result[i].sum() - 1.0) < 1e-6


def test_validate_and_normalize_zero_row():
    """All-zero row becomes uniform after normalization."""
    probs = np.array([[0.0, 0.0, 0.0], [0.5, 0.3, 0.2]])
    result = _validate_and_normalize_proba(probs)
    assert np.allclose(result[0], [1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0])


# ---------------------------------------------------------------------------
# _validate_weights
# ---------------------------------------------------------------------------

def test_validate_weights_basic():
    """Basic weight validation works."""
    w = _validate_weights([0.5, 0.3, 0.2])
    assert np.allclose(w, [0.5, 0.3, 0.2])
    assert abs(w.sum() - 1.0) < 1e-12


def test_validate_weights_unnormalized():
    """Unnormalized weights are auto-normalized."""
    w = _validate_weights([2.0, 2.0, 2.0])
    assert np.allclose(w, [1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0])


def test_validate_weights_negative():
    """Negative weights raise ValueError."""
    with pytest.raises(ValueError):
        _validate_weights([0.5, -0.1, 0.6])


# ---------------------------------------------------------------------------
# weights_equal
# ---------------------------------------------------------------------------

def test_weights_equal():
    w = weights_equal()
    assert np.allclose(w, [1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0])


# ---------------------------------------------------------------------------
# weights_from_dict
# ---------------------------------------------------------------------------

def test_weights_from_dict():
    w = weights_from_dict({"cnn": 0.5, "cnn_lstm": 0.3, "cnn_gru": 0.2})
    assert np.allclose(w, [0.5, 0.3, 0.2])


def test_weights_from_dict_missing_keys():
    """Missing keys default to 0.0 then get normalized."""
    w = weights_from_dict({"cnn": 1.0})  # only cnn specified
    # Should normalize: total = 1.0 -> cnn=1.0, others=0.0
    assert np.allclose(w, [1.0, 0.0, 0.0])


# ---------------------------------------------------------------------------
# weights_from_validation_histories
# ---------------------------------------------------------------------------

def test_weights_from_validation_histories_best():
    """Weights proportional to best val accuracy."""
    val_hist = {
        "cnn": {"accuracy": [0.3, 0.4, 0.5]},   # best = 0.5
        "cnn_lstm": {"accuracy": [0.2, 0.3, 0.35]},  # best = 0.35
        "cnn_gru": {"accuracy": [0.1, 0.2, 0.2]},  # best = 0.2 (max of [0.1, 0.2, 0.15])
    }
    w = weights_from_validation_histories(val_hist, mode="best_val_accuracy")
    # Proportional: 0.5 : 0.35 : 0.2 -> normalized
    expected = np.array([0.5, 0.35, 0.2]) / (0.5 + 0.35 + 0.2)
    assert np.allclose(w, expected)


def test_weights_from_validation_histories_equal_when_none():
    """None histories returns equal weights."""
    w = weights_from_validation_histories(None)
    assert np.allclose(w, [1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0])


def test_weights_from_validation_histories_zero_scores():
    """All-zero scores fall back to equal weights."""
    val_hist = {
        "cnn": {"accuracy": [0.0, 0.0, 0.0]},
        "cnn_lstm": {"accuracy": [0.0, 0.0, 0.0]},
        "cnn_gru": {"accuracy": [0.0, 0.0, 0.0]},
    }
    w = weights_from_validation_histories(val_hist, mode="best_val_accuracy")
    assert np.allclose(w, [1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0])


# ---------------------------------------------------------------------------
# Ensemble prediction with dummy models
# ---------------------------------------------------------------------------

def test_ensemble_predict_equal_weights():
    """Ensemble with equal weights produces correct weighted average."""
    # Three models with known constant probability vectors
    cnn_probs = np.array([[0.8, 0.1, 0.1]])  # [UP, DOWN, SIDEWAYS]
    lstm_probs = np.array([[0.2, 0.7, 0.1]])
    gru_probs = np.array([[0.1, 0.2, 0.7]])

    models = (
        _DummyCNN1D(cnn_probs),
        _DummyCNNLSTM(lstm_probs),
        _DummyCNNGRU(gru_probs),
    )

    X_dummy = np.random.randn(1, 20, 10).astype(np.float32)

    result = ensemble_predict(
        X_dummy,
        model_cnn=models[0],
        model_cnn_lstm=models[1],
        model_cnn_gru=models[2],
        weight_mode="equal",
    )

    # Equal weights: (1/3)*cnn + (1/3)*lstm + (1/3)*gru
    expected_ensemble = (cnn_probs + lstm_probs + gru_probs) / 3.0
    # Expected: ((0.8+0.2+0.1)/3, (0.1+0.7+0.2)/3, (0.1+0.1+0.7)/3) = (1.1/3, 1.0/3, 0.9/3)
    expected = np.array([1.1 / 3.0, 1.0 / 3.0, 0.9 / 3.0])

    assert np.allclose(result["ensemble_probabilities"], expected)
    # Trend should be class with max probability: 0.9/3 = UP (index 0)
    assert result["trend"] == 0  # UP
    assert abs(result["confidence"] - float(expected[0])) < 1e-12
    # Weights should be equal
    assert np.allclose(result["model_weights"], [1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0])


def test_ensemble_predict_custom_weights():
    """Ensemble with custom weights produces weighted average."""
    cnn_probs = np.array([[0.8, 0.1, 0.1]])
    lstm_probs = np.array([[0.2, 0.7, 0.1]])
    gru_probs = np.array([[0.1, 0.2, 0.7]])

    models = (
        _DummyCNN1D(cnn_probs),
        _DummyCNNLSTM(lstm_probs),
        _DummyCNNGRU(gru_probs),
    )

    X_dummy = np.random.randn(1, 20, 10).astype(np.float32)

    # Custom weights: cnn=0.5, lstm=0.3, gru=0.2
    result = ensemble_predict(
        X_dummy,
        model_cnn=models[0],
        model_cnn_lstm=models[1],
        model_cnn_gru=models[2],
        weights=[0.5, 0.3, 0.2],
    )

    # Manual calculation:
    # P = 0.5*[0.8,0.1,0.1] + 0.3*[0.2,0.7,0.1] + 0.2*[0.1,0.2,0.7]
    # = [0.4 + 0.06 + 0.02, 0.05 + 0.21 + 0.04, 0.05 + 0.03 + 0.14]
    # = [0.48, 0.30, 0.22]
    expected = np.array([0.48, 0.30, 0.22])

    assert np.allclose(result["ensemble_probabilities"], expected)
    # Trend = argmax = 0 (UP) with confidence 0.48
    assert result["trend"] == 0
    assert abs(result["confidence"] - 0.48) < 1e-12
    assert np.allclose(result["model_weights"], [0.5, 0.3, 0.2])


def test_ensemble_predict_from_validation_weights():
    """Ensemble weights derived from validation histories."""
    cnn_probs = np.array([[0.8, 0.1, 0.1]])
    lstm_probs = np.array([[0.2, 0.7, 0.1]])
    gru_probs = np.array([[0.1, 0.2, 0.7]])

    models = (
        _DummyCNN1D(cnn_probs),
        _DummyCNNLSTM(lstm_probs),
        _DummyCNNGRU(gru_probs),
    )

    X_dummy = np.random.randn(1, 20, 10).astype(np.float32)

    val_hist = {
        "cnn": {"accuracy": [0.3, 0.5, 0.6]},   # best = 0.6
        "cnn_lstm": {"accuracy": [0.2, 0.4, 0.45]},  # best = 0.45
        "cnn_gru": {"accuracy": [0.1, 0.2, 0.3]},  # best = 0.3
    }

    result = ensemble_predict(
        X_dummy,
        model_cnn=models[0],
        model_cnn_lstm=models[1],
        model_cnn_gru=models[2],
        weight_mode="from_validation",
        val_histories=val_hist,
    )

    # Scores: cnn=0.6, lstm=0.45, gru=0.3 -> total=1.35
    # Weights: cnn=0.6/1.35, lstm=0.45/1.35, gru=0.3/1.35
    total = 0.6 + 0.45 + 0.3
    expected_w = np.array([0.6 / total, 0.45 / total, 0.3 / total])

    # Ensemble: w1*cnn + w2*lstm + w3*gru
    # = (0.6/1.35)*[0.8,0.1,0.1] + (0.45/1.35)*[0.2,0.7,0.1] + (0.3/1.35)*[0.1,0.2,0.7]
    # Let's just verify weights are correct
    assert np.allclose(result["model_weights"], expected_w)

    # Verify ensemble probabilities equal weighted average with those weights
    w = result["model_weights"]
    manual_ensemble = w[0] * cnn_probs + w[1] * lstm_probs + w[2] * gru_probs
    assert np.allclose(result["ensemble_probabilities"], manual_ensemble)


def test_ensemble_return_keys():
    """Ensemble result contains all required keys."""
    cnn_probs = np.array([[0.8, 0.1, 0.1]])
    lstm_probs = np.array([[0.2, 0.7, 0.1]])
    gru_probs = np.array([[0.1, 0.2, 0.7]])

    models = (
        _DummyCNN1D(cnn_probs),
        _DummyCNNLSTM(lstm_probs),
        _DummyCNNGRU(gru_probs),
    )

    X_dummy = np.random.randn(1, 20, 10).astype(np.float32)

    result = ensemble_predict(
        X_dummy,
        model_cnn=models[0],
        model_cnn_lstm=models[1],
        model_cnn_gru=models[2],
    )

    required_keys = {"trend", "confidence", "ensemble_probabilities",
                     "individual_model_predictions", "model_weights"}
    assert set(result.keys()) == required_keys

    # Check types
    assert isinstance(result["trend"], int)
    assert isinstance(result["confidence"], float)
    assert isinstance(result["ensemble_probabilities"], np.ndarray)
    assert result["ensemble_probabilities"].shape == (3,)
    assert isinstance(result["individual_model_predictions"], dict)
    assert set(result["individual_model_predictions"].keys()) == {"cnn", "cnn_lstm", "cnn_gru"}
    for v in result["individual_model_predictions"].values():
        assert isinstance(v, np.ndarray)
        assert v.shape == (1, 3)  # one sample
    assert isinstance(result["model_weights"], np.ndarray)
    assert result["model_weights"].shape == (3,)


def test_ensemble_individual_models_returned():
    """Each model's probability vector is returned individually."""
    cnn_probs = np.array([[0.8, 0.1, 0.1]])
    lstm_probs = np.array([[0.2, 0.7, 0.1]])
    gru_probs = np.array([[0.1, 0.2, 0.7]])

    models = (
        _DummyCNN1D(cnn_probs),
        _DummyCNNLSTM(lstm_probs),
        _DummyCNNGRU(gru_probs),
    )

    X_dummy = np.random.randn(1, 20, 10).astype(np.float32)

    result = ensemble_predict(
        X_dummy,
        model_cnn=models[0],
        model_cnn_lstm=models[1],
        model_cnn_gru=models[2],
    )

    assert np.allclose(result["individual_model_predictions"]["cnn"], cnn_probs)
    assert np.allclose(result["individual_model_predictions"]["cnn_lstm"], lstm_probs)
    assert np.allclose(result["individual_model_predictions"]["cnn_gru"], gru_probs)