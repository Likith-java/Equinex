"""Domain-level exceptions for the inference pipeline.

These are deliberately free of stack traces and absolute filesystem paths so
they can be safely translated into HTTP error responses by the API layer.
"""

from __future__ import annotations


class InferenceServiceError(Exception):
    """Base class for all controlled inference failures."""

    code: str = "internal_error"

    def __init__(self, message: str, *, code: str | None = None) -> None:
        super().__init__(message)
        if code is not None:
            self.code = code


class InvalidSymbolError(InferenceServiceError):
    """The symbol is malformed or no dataset exists for it."""

    code = "invalid_symbol"


class InsufficientDataError(InferenceServiceError):
    """The symbol's history is too short for a prediction window."""

    code = "insufficient_data"


class DataProviderError(InferenceServiceError):
    """Historical data could not be read or is structurally invalid."""

    code = "data_provider_failure"


class ModelLoadError(InferenceServiceError):
    """A required model/scaler artifact is missing or could not be loaded."""

    code = "model_loading_failure"


class ModelNotReadyError(InferenceServiceError):
    """The service has not finished loading its models at startup."""

    code = "model_not_ready"


class InferenceFailureError(InferenceServiceError):
    """A model or downstream step raised while producing a prediction."""

    code = "inference_failure"


__all__ = [
    "DataProviderError",
    "InferenceFailureError",
    "InferenceServiceError",
    "InsufficientDataError",
    "InvalidSymbolError",
    "ModelLoadError",
    "ModelNotReadyError",
]
