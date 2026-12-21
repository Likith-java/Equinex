"""Production-style inference pipeline for financial time-series classifiers.

End-to-end pipeline that:

1. Validates the requested symbol and loads its historical data.
2. Applies the exact feature-engineering pipeline used during training.
3. Transforms features with the persisted scaler (never refit at inference).
4. Selects the most recent time-series window.
5. Generates per-model probability vectors from pre-loaded models.
6. Combines them with equal weights.
7. Computes the risk level and a deterministic explanation.
8. Returns a structured result dict.

Models and the scaler are loaded **once at application startup** by
``api.service.PredictionService`` and injected via ``run_inference_with_models``.
``run_inference`` remains as a convenience entry point for scripts and tests
that do not need to hold the models across requests.
"""

from __future__ import annotations

import logging
import math
import re
from pathlib import Path
from typing import Any, Dict, Mapping, Optional

import numpy as np
import pandas as pd

from config.config import RiskThresholds, get_settings
from explanation.explanation_engine import generate_explanation
from inference.exceptions import (
    DataProviderError,
    InferenceFailureError,
    InsufficientDataError,
    InvalidSymbolError,
    ModelLoadError,
)
from models.ensemble import _validate_and_normalize_proba

logger = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DATA_RAW_DIR = PROJECT_ROOT / "data" / "raw"

_MODEL_NAMES = ("cnn", "cnn_lstm", "cnn_gru")
_SYMBOL_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$")


def _validate_symbol(symbol: str) -> str:
    """Return a normalised symbol or raise :class:`InvalidSymbolError`."""
    if not isinstance(symbol, str) or not symbol.strip():
        raise InvalidSymbolError("Symbol must be a non-empty string.")
    cleaned = symbol.strip()
    if ".." in cleaned or not _SYMBOL_RE.fullmatch(cleaned):
        raise InvalidSymbolError(f"Invalid symbol '{cleaned}'.")
    return cleaned


def _safe_float(value: Any) -> Optional[float]:
    """Convert a value to a JSON-safe float, mapping non-finite values to None."""
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def run_inference_with_models(
    symbol: str,
    *,
    models: Mapping[str, Any],
    scaler: Any,
    settings: Any = None,
    model_names: Optional[list[str]] = None,
    ensemble_mode: str = "equal",
    risk_thresholds: Optional[RiskThresholds] = None,
) -> Dict[str, Any]:
    """Run inference using pre-loaded models and a pre-loaded scaler.

    This is the entry point used by the API so that model artifacts are read
    once at startup rather than on every request.
    """
    symbol = _validate_symbol(symbol)
    if settings is None:
        settings = get_settings()
    if risk_thresholds is None:
        risk_thresholds = settings.risk_thresholds
    if ensemble_mode not in ("equal", "from_validation"):
        raise InferenceFailureError(f"Unknown ensemble mode '{ensemble_mode}'.")

    if model_names is None:
        model_names = list(_MODEL_NAMES)
    if not model_names:
        raise InferenceFailureError("At least one model must be selected.")
    missing_models = [name for name in model_names if name not in models]
    if missing_models:
        raise ModelLoadError(
            "Models are not loaded: " + ", ".join(sorted(missing_models))
        )

    # -- 1. Load historical data ------------------------------------------
    csv_path = DATA_RAW_DIR / f"{symbol}.csv"
    if not csv_path.exists():
        raise InvalidSymbolError(
            f"No historical data is available for symbol '{symbol}'."
        )

    try:
        raw_df = pd.read_csv(csv_path)
    except (pd.errors.ParserError, pd.errors.EmptyDataError, OSError, UnicodeDecodeError) as exc:
        raise DataProviderError(
            f"Historical data for '{symbol}' could not be read."
        ) from exc

    required_columns = {"Date", "Close"}
    if not required_columns.issubset(raw_df.columns):
        raise DataProviderError(
            f"Historical data for '{symbol}' is missing required columns."
        )

    try:
        raw_df["Date"] = pd.to_datetime(raw_df["Date"], errors="coerce")
    except Exception as exc:  # noqa: BLE001 - converted to a controlled error
        raise DataProviderError(
            f"Historical dates for '{symbol}' could not be parsed."
        ) from exc
    if raw_df["Date"].isna().all():
        raise DataProviderError(f"Historical data for '{symbol}' has no valid dates.")

    min_rows = int(settings.min_required_rows)
    if len(raw_df) < min_rows:
        raise InsufficientDataError(
            f"Symbol '{symbol}' has {len(raw_df)} historical rows; "
            f"at least {min_rows} are required."
        )

    # -- 2. Feature engineering (mirrors the training pipeline) -----------
    from preprocessing.cleaning import load_and_clean
    from preprocessing.features import build_features

    try:
        cleaned, _ = load_and_clean(csv_path, symbol, settings)
        featured = build_features(cleaned)
    except (ValueError, KeyError, FileNotFoundError, OSError) as exc:
        raise DataProviderError(
            f"Historical data for '{symbol}' could not be processed."
        ) from exc

    feature_cols = [col for col in settings.feature_columns if col in featured.columns]
    missing_features = [col for col in settings.feature_columns if col not in featured.columns]
    if missing_features:
        raise DataProviderError(
            f"Feature engineering for '{symbol}' produced missing columns."
        )

    featured = featured.dropna(subset=feature_cols).reset_index(drop=True)
    window_size = int(settings.window_size)
    if len(featured) < window_size:
        raise InsufficientDataError(
            f"Symbol '{symbol}' has {len(featured)} usable rows; "
            f"a window of {window_size} rows is required."
        )

    # -- 3. Scale and select the most recent window -----------------------
    try:
        X_raw = featured[feature_cols].astype(np.float32).to_numpy()
        X_scaled = np.asarray(scaler.transform(X_raw), dtype=np.float32)
    except Exception as exc:  # noqa: BLE001 - converted to a controlled error
        raise InferenceFailureError("Feature scaling failed during inference.") from exc

    if X_scaled.ndim != 2 or X_scaled.shape[0] < window_size:
        raise InferenceFailureError("Scaled features have an invalid shape.")

    # ``clean_ohlcv`` sorts ascending, so the tail is the latest window.
    latest_window = X_scaled[-window_size:].reshape(1, window_size, len(feature_cols))

    # -- 4. Per-model probabilities ---------------------------------------
    class_names = list(settings.class_names)
    model_predictions: Dict[str, Dict[str, Any]] = {}

    for name in model_names:
        model = models[name]
        try:
            probs = np.asarray(model.predict_proba(latest_window), dtype=float)
        except Exception as exc:  # noqa: BLE001 - converted to a controlled error
            raise InferenceFailureError(
                f"Model '{name}' failed during inference."
            ) from exc

        if probs.ndim == 1:
            probs = probs.reshape(1, -1)
        if probs.shape[0] < 1 or probs.shape[1] != len(class_names):
            raise InferenceFailureError(
                f"Model '{name}' returned an invalid probability vector."
            )
        if not np.all(np.isfinite(probs)):
            raise InferenceFailureError(
                f"Model '{name}' returned non-finite probabilities."
            )

        probs = _validate_and_normalize_proba(probs)[0]
        probs_dict = {cls: float(value) for cls, value in zip(class_names, probs)}
        trend_idx = int(probs.argmax())
        model_predictions[name] = {
            "probabilities": probs_dict,
            "trend": class_names[trend_idx],
            "confidence": float(probs[trend_idx]),
        }

    # -- 5. Equal-weight ensemble ----------------------------------------
    ensemble_probs = np.zeros(len(class_names), dtype=float)
    for prediction in model_predictions.values():
        for idx, cls in enumerate(class_names):
            ensemble_probs[idx] += prediction["probabilities"][cls]
    ensemble_probs /= len(model_predictions)

    ensemble_idx = int(ensemble_probs.argmax())
    ensemble_trend = class_names[ensemble_idx]
    ensemble_confidence = float(ensemble_probs[ensemble_idx])

    # -- 6. Risk level ----------------------------------------------------
    down_prob = ensemble_probs[class_names.index("DOWN")]
    up_prob = ensemble_probs[class_names.index("UP")]
    if down_prob >= risk_thresholds.down_prob_high:
        risk_level = "HIGH"
    elif (
        down_prob <= risk_thresholds.down_prob_low
        and up_prob >= risk_thresholds.up_prob_high
    ):
        risk_level = "LOW"
    else:
        risk_level = "MEDIUM"

    # -- 7. Indicators from the latest bar --------------------------------
    latest_bar = featured.iloc[-1]
    indicators: Dict[str, Optional[float]] = {
        "rsi": _safe_float(latest_bar.get("RSI_14")),
        "sma": _safe_float(latest_bar.get("SMA_20")),
        "ema": _safe_float(latest_bar.get("EMA_20")),
        "macd": _safe_float(latest_bar.get("MACD")),
        "momentum": _safe_float(latest_bar.get("MOMENTUM_10")),
        "volatility": _safe_float(latest_bar.get("VOLATILITY_10")),
        "volume_change": _safe_float(latest_bar.get("VOLUME_CHANGE")),
    }

    # -- 8. Explanation ---------------------------------------------------
    try:
        explanation_result = generate_explanation(
            trend=ensemble_trend,
            confidence=ensemble_confidence,
            risk=risk_level,
            rsi=indicators["rsi"] if indicators["rsi"] is not None else 0.0,
            sma=indicators["sma"] if indicators["sma"] is not None else 0.0,
            ema=indicators["ema"] if indicators["ema"] is not None else 0.0,
            macd=indicators["macd"] if indicators["macd"] is not None else 0.0,
            momentum=indicators["momentum"] if indicators["momentum"] is not None else 0.0,
            volatility=indicators["volatility"] if indicators["volatility"] is not None else 0.0,
            volume_change=indicators["volume_change"] if indicators["volume_change"] is not None else 0.0,
        )
    except Exception as exc:  # noqa: BLE001 - converted to a controlled error
        raise InferenceFailureError("Explanation generation failed.") from exc

    # -- 9. Assemble the response ----------------------------------------
    result: Dict[str, Any] = {
        "symbol": symbol,
        "trend": ensemble_trend,
        "confidence": round(ensemble_confidence, 4),
        "risk": risk_level,
        "indicators": indicators,
        "model_predictions": model_predictions,
        "ensemble": {
            "probabilities": {
                cls: float(ensemble_probs[idx]) for idx, cls in enumerate(class_names)
            },
            "trend": ensemble_trend,
            "confidence": round(ensemble_confidence, 4),
            "weights": [1.0 / len(model_names)] * len(model_names),
        },
        "explanation": {
            "summary": explanation_result["summary"],
            "supporting_factors": explanation_result["supporting_factors"],
            "risk_explanation": explanation_result["risk_explanation"],
            "disclaimer": explanation_result["disclaimer"],
        },
        "model_version": settings.dataset_version,
    }

    logger.info(
        "Inference for %s: trend=%s confidence=%.4f risk=%s",
        symbol,
        ensemble_trend,
        ensemble_confidence,
        risk_level,
    )
    return result


def run_inference(
    symbol: str,
    *,
    model_names: Optional[list[str]] = None,
    ensemble_mode: str = "equal",
    risk_thresholds: Optional[RiskThresholds] = None,
) -> Dict[str, Any]:
    """Convenience wrapper that loads artifacts and runs inference once.

    For long-lived processes (the FastAPI service) use
    :func:`run_inference_with_models` with models loaded at startup instead.
    """
    from inference.artifacts import load_model, load_scaler

    settings = get_settings()
    scaler = load_scaler(settings)
    models = {
        name: load_model(name, settings)
        for name in (model_names or list(_MODEL_NAMES))
    }
    return run_inference_with_models(
        symbol,
        models=models,
        scaler=scaler,
        settings=settings,
        model_names=model_names,
        ensemble_mode=ensemble_mode,
        risk_thresholds=risk_thresholds,
    )


__all__ = ["run_inference", "run_inference_with_models"]
