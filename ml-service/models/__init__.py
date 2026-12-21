"""Model registry, shared contracts and public re-exports.

The neural-network ARCHITECTURES (CNN1D, CNNLSTM, CNNGRU) are deliberately NOT
implemented yet — the repository is being stood up in layers.  Their classes,
hyper-parameter contracts and the unified :class:`BaseSequenceClassifier`
interface exist so training/evaluation/API code can target stable signatures
now, and the architectures can be dropped in without refactoring.

What IS implemented here:
* ``MODEL_NAMES`` + ``get_registered_models()`` — stable identifiers.
* ``combine_probabilities`` / ``Ensemble`` — the deterministic ensemble math.

No model weights, metrics or predictions are fabricated anywhere.
"""

from __future__ import annotations

import logging

from config.config import Settings

logger = logging.getLogger(__name__)

# Model names are stable identifiers across CLIs, the API and saved weights.
MODEL_NAMES: tuple[str, str, str] = ("cnn", "cnn_lstm", "cnn_gru")

from models.base import BaseSequenceClassifier, ModelSignature  # noqa: E402  (re-export)
from models.ensemble import Ensemble, EnsemblePrediction, combine_probabilities  # noqa: E402  (re-export)

__all__ = [
    "BaseSequenceClassifier",
    "Ensemble",
    "EnsemblePrediction",
    "MODEL_NAMES",
    "ModelSignature",
    "combine_probabilities",
    "create_classifier",
    "get_registered_models",
]


def get_registered_models() -> dict[str, type[BaseSequenceClassifier]]:
    """Return ``{model_name: classifier_class}``.

    Imported lazily so a missing DL backend never breaks importing the models
    package (evaluation/API/tests that only need the interface stay light).
    """
    from models.cnn import CNN1D
    from models.cnn_gru import CNNGRU
    from models.cnn_lstm import CNNLSTM

    return {"cnn": CNN1D, "cnn_lstm": CNNLSTM, "cnn_gru": CNNGRU}


def create_classifier(
    model_name: str,
    settings: Settings,
) -> BaseSequenceClassifier:
    """Instantiate a registered classifier by name."""
    try:
        cls = get_registered_models()[model_name]
    except KeyError as exc:
        raise KeyError(
            f"unknown model {model_name!r}; expected one of {MODEL_NAMES}"
        ) from exc
    return cls(settings)