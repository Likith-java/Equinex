"""Application-scoped prediction service.

Owns the settings, scaler and model objects for the lifetime of the process.
Loading happens once in :meth:`PredictionService.load`, invoked at application
startup, so ``POST /predict`` only performs inference.
"""

from __future__ import annotations

import logging
import time
from typing import Any, Mapping

from config.config import get_settings
from inference.artifacts import load_model, load_scaler, validate_artifacts
from inference.exceptions import (
    InferenceFailureError,
    InferenceServiceError,
    ModelLoadError,
    ModelNotReadyError,
)
from inference.predictor import run_inference_with_models
from models import MODEL_NAMES

logger = logging.getLogger("api.service")


class PredictionService:
    """Holds pre-loaded inference artifacts and serves predictions."""

    def __init__(
        self,
        settings: Any,
        scaler: Any,
        models: Mapping[str, Any],
        artifacts: Mapping[str, bool],
    ) -> None:
        self.settings = settings
        self.scaler = scaler
        self.models = dict(models)
        self.artifacts = dict(artifacts)
        self.model_version = str(settings.dataset_version)

    @property
    def model_loaded(self) -> bool:
        return all(name in self.models for name in MODEL_NAMES) and self.scaler is not None

    @property
    def ready(self) -> bool:
        return self.model_loaded and bool(self.artifacts.get("all_present"))

    @classmethod
    def load(cls, settings: Any = None) -> "PredictionService":
        """Validate artifacts and load every model exactly once."""
        if settings is None:
            settings = get_settings()
        logger.info("Loading inference artifacts at startup")
        try:
            artifacts = validate_artifacts(settings)
            scaler = load_scaler(settings)
            models = {name: load_model(name, settings) for name in MODEL_NAMES}
        except ModelLoadError:
            raise
        except Exception as exc:  # noqa: BLE001 - converted to a controlled error
            raise ModelLoadError("Inference models could not be loaded.") from exc

        service = cls(settings, scaler, models, artifacts)
        logger.info(
            "Inference models ready (version=%s, models=%s)",
            service.model_version,
            ", ".join(MODEL_NAMES),
        )
        return service

    def predict(self, symbol: str) -> dict[str, Any]:
        """Run inference for ``symbol`` using the pre-loaded artifacts."""
        if not self.ready:
            raise ModelNotReadyError("Inference models are not available.")

        started = time.perf_counter()
        try:
            result = run_inference_with_models(
                symbol,
                models=self.models,
                scaler=self.scaler,
                settings=self.settings,
            )
        except InferenceServiceError:
            raise
        except Exception as exc:  # noqa: BLE001 - converted to a controlled error
            raise InferenceFailureError("Prediction could not be completed.") from exc

        logger.info("Prediction for %s completed in %.3fs", symbol, time.perf_counter() - started)
        return result


__all__ = ["PredictionService"]
