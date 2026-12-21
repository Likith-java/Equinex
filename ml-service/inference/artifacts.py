"""Inference artifact loader for genuinely trained artifacts.

This module never creates placeholder weights or scalers.  Artifacts are
produced only by ``python -m training.train_all`` from the real historical
CSVs, and are validated before the service can become ready.
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

import joblib

from config.config import get_settings
from inference.exceptions import ModelLoadError
from models.torch_architectures import load_bundle

logger = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parent.parent
ARTIFACTS_DIR = PROJECT_ROOT / "inference" / "artifacts"

_MODEL_ARTIFACTS = {
    "cnn": ARTIFACTS_DIR / "cnn_model.pt",
    "cnn_lstm": ARTIFACTS_DIR / "cnn_lstm_model.pt",
    "cnn_gru": ARTIFACTS_DIR / "cnn_gru_model.pt",
}
_SCALER_ARTIFACT = ARTIFACTS_DIR / "scaler.joblib"
_TRAINING_METADATA = ARTIFACTS_DIR / "training_metadata.json"

REQUIRED_ARTIFACT_NAMES = tuple(_MODEL_ARTIFACTS) + ("scaler",)


def artifact_status(settings: Any = None) -> dict[str, Any]:
    """Report which required, genuinely trained artifacts exist on disk."""
    del settings  # paths are fixed relative to the project root
    status = {name: path.exists() for name, path in _MODEL_ARTIFACTS.items()}
    status["scaler"] = _SCALER_ARTIFACT.exists()
    status["all_present"] = all(status.values())
    return status


def validate_artifacts(settings: Any = None, *, ensure: bool = False) -> dict[str, Any]:
    """Validate that every trained artifact exists and can be loaded.

    ``ensure`` is kept only for signature compatibility with older callers and
    is ignored — there is deliberately no synthetic fallback.

    Raises
    ------
    ModelLoadError
        If an artifact is missing, corrupt, or does not match its model.
    """
    del ensure
    if settings is None:
        settings = get_settings()

    status = artifact_status(settings)
    missing = [
        name for name, present in status.items()
        if name != "all_present" and not present
    ]
    if missing:
        raise ModelLoadError(
            "Trained artifacts are missing: " + ", ".join(sorted(missing))
            + ". Run 'python -m training.train_all' first."
        )

    for name, path in _MODEL_ARTIFACTS.items():
        try:
            bundle = load_bundle(path)
        except Exception as exc:  # noqa: BLE001 - converted to a controlled error
            raise ModelLoadError(f"Trained model artifact for '{name}' is unreadable") from exc
        if bundle.get("config", {}).get("arch") != name:
            raise ModelLoadError(f"Trained model artifact for '{name}' has the wrong architecture")
        if not bundle.get("state_dict"):
            raise ModelLoadError(f"Trained model artifact for '{name}' has no learned weights")

    try:
        scaler = joblib.load(_SCALER_ARTIFACT)
    except Exception as exc:  # noqa: BLE001 - converted to a controlled error
        raise ModelLoadError("Trained scaler artifact is unreadable") from exc
    if not hasattr(scaler, "transform") or not hasattr(scaler, "mean_"):
        raise ModelLoadError("Trained scaler artifact is not a fitted scaler")
    if len(scaler.mean_) != len(settings.feature_columns):
        raise ModelLoadError("Trained scaler artifact has the wrong feature count")

    logger.info("All trained inference artifacts validated")
    return status


def load_scaler(settings: Any = None) -> Any:
    """Return the scaler fitted on the chronological training split."""
    if settings is None:
        settings = get_settings()
    validate_artifacts(settings)
    return joblib.load(_SCALER_ARTIFACT)


def load_model(model_name: str, settings: Any = None) -> Any:
    """Load a trained classifier by name (weights restored from disk)."""
    if settings is None:
        settings = get_settings()
    if model_name not in _MODEL_ARTIFACTS:
        raise ModelLoadError(f"Unknown model '{model_name}'")

    from models import get_registered_models

    try:
        # ``load`` is a classmethod returning a fully restored instance.
        model = get_registered_models()[model_name].load(
            str(_MODEL_ARTIFACTS[model_name]), settings
        )
    except ModelLoadError:
        raise
    except Exception as exc:  # noqa: BLE001 - converted to a controlled error
        raise ModelLoadError(f"Trained model '{model_name}' could not be loaded") from exc
    return model


def training_metadata() -> dict[str, Any]:
    """Return the metadata written by the last real training run, if present."""
    if not _TRAINING_METADATA.exists():
        return {}
    import json

    return json.loads(_TRAINING_METADATA.read_text(encoding="utf-8"))


__all__ = [
    "ARTIFACTS_DIR",
    "PROJECT_ROOT",
    "REQUIRED_ARTIFACT_NAMES",
    "artifact_status",
    "load_model",
    "load_scaler",
    "training_metadata",
    "validate_artifacts",
]
