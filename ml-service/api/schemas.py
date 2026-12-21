"""Pydantic schemas for the ML prediction API.

Request validation happens here (before any inference work); response schemas
document and validate the exact JSON shape returned by the endpoints.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

Trend = Literal["UP", "DOWN", "SIDEWAYS"]
Risk = Literal["LOW", "MEDIUM", "HIGH"]


class PredictRequest(BaseModel):
    """Body of ``POST /predict``."""

    model_config = ConfigDict(str_strip_whitespace=True)

    symbol: str = Field(
        ...,
        min_length=1,
        max_length=32,
        pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]*$",
        description="NSE ticker symbol, e.g. RELIANCE or RELIANCE.NS",
    )

    @field_validator("symbol")
    @classmethod
    def reject_traversal(cls, value: str) -> str:
        if ".." in value:
            raise ValueError("Invalid symbol")
        return value


class Indicators(BaseModel):
    """Technical indicators computed from the latest historical bar."""

    rsi: float | None = None
    sma: float | None = None
    ema: float | None = None
    momentum: float | None = None
    volatility: float | None = None
    macd: float | None = None
    volume_change: float | None = None


class ModelPrediction(BaseModel):
    """One model's probability vector and derived trend."""

    probabilities: dict[str, float]
    trend: Trend
    confidence: float = Field(ge=0.0, le=1.0)


class ModelPredictions(BaseModel):
    """Per-model predictions from the three registered architectures."""

    cnn: ModelPrediction
    cnn_lstm: ModelPrediction
    cnn_gru: ModelPrediction


class EnsemblePrediction(BaseModel):
    """Equal-weight ensemble combination."""

    probabilities: dict[str, float]
    trend: Trend
    confidence: float = Field(ge=0.0, le=1.0)
    weights: list[float]


class Explanation(BaseModel):
    """Deterministic, human-readable explanation of the prediction."""

    summary: str
    supporting_factors: list[str]
    risk_explanation: str
    disclaimer: str


class PredictResponse(BaseModel):
    """Body returned by ``POST /predict``."""

    symbol: str
    trend: Trend
    confidence: float = Field(ge=0.0, le=1.0)
    risk: Risk
    indicators: Indicators
    model_predictions: ModelPredictions
    ensemble: EnsemblePrediction
    explanation: Explanation
    model_version: str


class HealthResponse(BaseModel):
    """Body returned by ``GET /health``."""

    status: Literal["ok", "degraded"]
    ready: bool
    model_loaded: bool
    model_version: str
    artifacts: dict[str, bool]


class ModelStatusResponse(BaseModel):
    """Body returned by ``GET /model-status``."""

    ready: bool
    model_loaded: bool
    models: list[str]
    artifacts: dict[str, bool]
    model_version: str


class ErrorResponse(BaseModel):
    """Controlled error body (never includes stack traces)."""

    error: str
    message: str


__all__ = [
    "EnsemblePrediction",
    "ErrorResponse",
    "Explanation",
    "HealthResponse",
    "Indicators",
    "ModelPrediction",
    "ModelPredictions",
    "ModelStatusResponse",
    "PredictRequest",
    "PredictResponse",
    "Risk",
    "Trend",
]
