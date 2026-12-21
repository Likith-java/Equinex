"""Central config coverage: the keys the project contract demands."""

from __future__ import annotations

import pytest

from config.config import RISK_LEVELS, SUPPORTED_CLASSES, RiskThresholds, Settings


def test_required_config_keys_exist() -> None:
    """Every constant named in the project brief must be configurable here."""
    s = Settings()
    assert s.window_size == 30
    assert s.prediction_horizon == 5
    assert s.up_threshold == 0.005
    assert s.down_threshold == 0.005
    assert s.train_ratio == 0.70
    assert s.validation_ratio == 0.15
    assert s.test_ratio == 0.15
    assert s.batch_size == 128
    assert s.epochs == 60
    assert s.learning_rate == 1e-3
    assert s.random_seed == 42
    assert set(s.model_weights) == {"cnn", "cnn_lstm", "cnn_gru"}
    assert set(s.risk_thresholds.__dataclass_fields__) == {
        "down_prob_high",
        "down_prob_low",
        "up_prob_high",
        "volatility_high",
        "volatility_low",
    }
    assert "RETURN" in s.feature_columns
    assert "SMA_50" in s.feature_columns
    assert SUPPORTED_CLASSES == ("UP", "DOWN", "SIDEWAYS")
    assert RISK_LEVELS == ("LOW", "MEDIUM", "HIGH")


def test_split_ratios_sum_to_one() -> None:
    assert Settings().split_sum() == pytest.approx(1.0)


def test_invalid_split_ratios_rejected() -> None:
    with pytest.raises(ValueError, match="sum to 1"):
        Settings(
            train_ratio=0.8,
            validation_ratio=0.1,
            test_ratio=0.1 + 0.05,
        ).validate()


def test_invalid_horizon_rejected() -> None:
    with pytest.raises(ValueError, match="prediction_horizon"):
        Settings(prediction_horizon=0).validate()


def test_invalid_model_weights_rejected() -> None:
    with pytest.raises(ValueError, match="sum to 1"):
        Settings(model_weights={"cnn": 0.5, "cnn_lstm": 0.5, "cnn_gru": 0.3}).validate()
    with pytest.raises(ValueError, match="unknown model weights"):
        Settings(model_weights={"cnn": 1.0, "other": 0.0, "cnn_lstm": 0.0}).validate()
    with pytest.raises(ValueError, match="non-negative"):
        Settings(model_weights={"cnn": 2.0, "cnn_lstm": -1.0, "cnn_gru": 0.0}).validate()


def test_risk_threshold_sanity() -> None:
    rt = RiskThresholds()
    assert rt.down_prob_low <= rt.down_prob_high
    assert rt.volatility_low <= rt.volatility_high


def test_sequence_length_alias() -> None:
    """Back-compat alias: older acquisition docs referenced sequence_length."""
    assert Settings().sequence_length == Settings().window_size


def test_path_helpers() -> None:
    s = Settings()
    assert s.class_weight_paths["cnn"].name == "cnn.weights.h5"
    assert s.weight_path("cnn_lstm").parent == s.saved_models_dir