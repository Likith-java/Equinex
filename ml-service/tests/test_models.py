"""Model contracts: registry, NotImplemented architectures, ensemble math."""

from __future__ import annotations

import numpy as np
import pytest

from config.config import Settings
from models import MODEL_NAMES, Ensemble, EnsemblePrediction, combine_probabilities, create_classifier, get_registered_models


@pytest.fixture
def settings() -> Settings:
    return Settings()


def test_registry_names() -> None:
    assert MODEL_NAMES == ("cnn", "cnn_lstm", "cnn_gru")
    assert set(get_registered_models()) == set(MODEL_NAMES)


def test_create_classifier_invalid_name(settings: Settings) -> None:
    with pytest.raises(KeyError, match="unknown model"):
        create_classifier("transformer", settings)


def test_architectures_build_and_predict(settings: Settings) -> None:
    """Each real architecture builds trainable weights and emits 3 probs."""
    import torch

    for name in MODEL_NAMES:
        cls = get_registered_models()[name]
        model = cls(settings)
        network = model.build()
        assert isinstance(network, torch.nn.Module)
        assert len(list(network.parameters())) > 0
        probs = model.predict_proba(np.zeros((2, settings.window_size, len(settings.feature_columns)), dtype=np.float32))
        assert probs.shape == (2, 3)
        np.testing.assert_allclose(probs.sum(axis=1), 1.0, atol=1e-6)


def test_combine_probabilities_mean() -> None:
    vecs = {
        "cnn": np.asarray([0.6, 0.2, 0.2]),
        "cnn_lstm": np.asarray([0.4, 0.5, 0.1]),
        "cnn_gru": np.asarray([0.5, 0.3, 0.2]),
    }
    out = combine_probabilities(vecs)
    assert isinstance(out, EnsemblePrediction)
    assert out.probabilities.shape == (3,)
    assert out.probabilities.sum() == pytest.approx(1.0, abs=1e-6)
    np.testing.assert_allclose(
        out.probabilities,
        np.asarray([0.5, 1.0 / 3.0, 1.0 / 6.0]),
        atol=1e-6,
    )
    assert out.predicted_class == "UP"
    assert out.confidence == pytest.approx(0.5)


def test_combine_probabilities_weighted() -> None:
    vecs = {
        "cnn": np.asarray([0.9, 0.05, 0.05]),
        "cnn_lstm": np.asarray([0.1, 0.8, 0.1]),
    }
    weights = {"cnn": 10.0, "cnn_lstm": 1.0}
    out = combine_probabilities(vecs, weights)
    assert out.predicted_class == "UP"  # heavy weight on cnn wins
    p = out.probabilities
    assert p[0] > 0.8 and p[1] < 0.2


def test_combine_probabilities_rejects_bad_inputs() -> None:
    with pytest.raises(ValueError, match="at least one"):
        combine_probabilities({})
    with pytest.raises(ValueError, match="sum to 1"):
        combine_probabilities({"cnn": np.asarray([0.5, 0.5, 0.5])})
    with pytest.raises(ValueError, match="no ensemble weight"):
        combine_probabilities(
            {"cnn": np.asarray([0.6, 0.2, 0.2])},
            weights={"cnn_lstm": 1.0},
        )


class _FakeModel:
    def __init__(self, proba: np.ndarray) -> None:
        self._proba = np.asarray(proba)

    def predict_proba(self, X: object) -> np.ndarray:  # noqa: ARG002
        return self._proba


def test_ensemble_orchestration(settings: Settings) -> None:
    ens = Ensemble(settings=settings, weights=dict(settings.model_weights))
    with pytest.raises(RuntimeError, match="no attached models"):
        ens.predict(np.zeros((10, 3), dtype=np.float32))

    ens.add_model("cnn", _FakeModel([0.6, 0.3, 0.1]))
    ens.add_model("cnn_lstm", _FakeModel([0.2, 0.7, 0.1]))
    ens.add_model("cnn_gru", _FakeModel([0.4, 0.4, 0.2]))
    assert ens.attached == ("cnn", "cnn_gru", "cnn_lstm")

    out = ens.predict(np.zeros((30, 3), dtype=np.float32))
    assert isinstance(out, EnsemblePrediction)
    assert out.probabilities.shape == (3,)
    assert out.probabilities.sum() == pytest.approx(1.0)
    # equal weights -> mean of the three vectors
    expected = (np.asarray([0.6, 0.3, 0.1]) + np.asarray([0.2, 0.7, 0.1]) + np.asarray([0.4, 0.4, 0.2])) / 3
    np.testing.assert_allclose(out.probabilities, expected, atol=1e-6)


def test_ensemble_rejects_unknown_model(settings: Settings) -> None:
    with pytest.raises(ValueError, match="unknown model"):
        Ensemble(settings).add_model("nope", _FakeModel([0.5, 0.3, 0.2]))


def test_ensemble_fit_save_deferred() -> None:
    ens = Ensemble()
    with pytest.raises(NotImplementedError):
        ens.fit(None)
    with pytest.raises(NotImplementedError):
        ens.save("x.h5")