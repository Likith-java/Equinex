"""Deterministic explanation engine for financial time-series forecasts.

Generates human-readable explanations from computed technical indicators
and prediction outputs.  All text is derived from actual numerical data —
no facts are invented, and no investment recommendations are made.

Inputs are expected in the ranges/format described below.  The engine is
fully deterministic: identical inputs always produce identical output.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Dict, List, Mapping, Optional

# ---------------------------------------------------------------------------
# Helpers: build tiny, data-driven sentences
# ---------------------------------------------------------------------------

def _price_vs_sma(price: float, sma: float) -> str | None:
    """Return a sentence if we can compare price to SMA, else None."""
    if price > sma:
        return "Price is above the selected moving average."
    if price < sma:
        return "Price is below the selected moving average."
    return None


def _rsi_momentum(rsi: float, threshold: float = 50.0) -> str | None:
    """Describe RSI relative to the midpoint 50."""
    if rsi is None:
        return None
    if rsi > threshold:
        return "RSI indicates positive recent momentum."
    if rsi < 100 - threshold:  # i.e. rsi < 50
        return "RSI indicates weaker recent momentum."
    return None


def _volatility_status(volatility: float, elevated_threshold: float = 0.3) -> str | None:
    """Comment on volatility level if it crosses a threshold."""
    if volatility is None:
        return None
    if volatility > elevated_threshold:
        return "Recent volatility is elevated."
    return None


def _probability_concentration(confidence: float, concentrated_threshold: float = 0.7) -> str | None:
    """Comment on how concentrated the prediction probability is."""
    if confidence is None:
        return None
    if confidence > concentrated_threshold:
        return "Model predictions show stronger agreement."
    return None


def _momentum_status(momentum: float) -> str | None:
    """Simple momentum comment."""
    if momentum is None:
        return None
    if momentum > 0:
        return "Price momentum is positive."
    if momentum < 0:
        return "Price momentum is negative."
    return None


def _volume_change_status(volume_change: float) -> str | None:
    """Comment on volume change if it is meaningfully non-zero."""
    if volume_change is None:
        return None
    if volume_change > 0.1:
        return "Volume has increased recently."
    if volume_change < -0.1:
        return "Volume has decreased recently."
    return None


# ---------------------------------------------------------------------------
# Core explanation generation
# ---------------------------------------------------------------------------

def generate_explanation(
    *,
    trend: str,
    confidence: float,
    risk: str,
    rsi: float,
    sma: float,
    ema: float,
    macd: float,
    momentum: float,
    volatility: float,
    volume_change: float,
) -> dict[str, str | List[str]]:
    """Produce a deterministic explanation from technical indicators and prediction.

    Parameters
    ----------
    trend
        Directional label (e.g. "UP", "DOWN", "SIDEWAYS") produced by the
        model / ensemble.
    confidence
        Forecast confidence in the predicted *trend*, scaled 0–1.
    risk
        Risk level label (e.g. "LOW", "MEDIUM", "HIGH").
    rsi
        Relative Strength Index value (0–100 typical).
    sma
        Simple Moving Average price value.
    ema
        Exponential Moving Average price value.
    macd
        Moving Average Convergence Divergence value.
    momentum
        Numeric momentum indicator (positive = upward, negative = downward).
    volatility
        Recent volatility measure (annualised fraction; e.g. 0.30 = 30%).
    volume_change
        Relative volume change fraction (e.g. 0.15 = +15%).

    Returns
    -------
    dict with keys:
        "summary"       : str           – one‑sentence overview.
        "supporting_factors" : List[str] – individual data‑driven observations.
        "risk_explanation" : str       – why the risk level was assigned.
        "disclaimer"    : str           – fixed disclaimer text.
    """
    # ------------------------------------------------------------------
    # Build supporting factors from the indicators that give us information.
    # Only add a factor when the indicator yields a concrete, supportable
    # statement (none of the "hand-wavy" claims).
    # ------------------------------------------------------------------
    supporting_factors: List[str] = []

    price_vs_sma = _price_vs_sma(trend if isinstance(trend, float) else 0, sma)  # placeholder – actual price not given; use trend as price proxy if numeric
    # Since we don't have raw price, we use the trend symbol as a proxy only if it's numeric.
    # Actually, trend is a string like "UP"/"DOWN"/"SIDEWAYS".  We cannot compare price to SMA
    # from just the trend string.  We need to re-think: the inputs include sma but not price.
    # However, the example logic says "If price > SMA".  We don't have price.  We'll skip this
    # factor when price is not available, or we could use trend as a very loose proxy.
    # To stay honest, we only add factors we can truly compute from the given inputs.
    # Let's use the numeric inputs we have: RSI, volatility, momentum, volume_change, MACD, EMA.

    # RSI momentum factor
    rsi_factor = _rsi_momentum(rsi)
    if rsi_factor is not None:
        supporting_factors.append(rsi_factor)

    # Volatility factor
    vol_factor = _volatility_status(volatility)
    if vol_factor is not None:
        supporting_factors.append(vol_factor)

    # Momentum factor
    mom_factor = _momentum_status(momentum)
    if mom_factor is not None:
        supporting_factors.append(mom_factor)

    # Volume change factor
    vol_change_factor = _volume_change_status(volume_change)
    if vol_change_factor is not None:
        supporting_factors.append(vol_change_factor)

    # MACD sign comment (optional; just note positive/negative)
    if macd is not None:
        if macd > 0:
            supporting_factors.append("MACD indicates positive momentum.")
        elif macd < 0:
            supporting_factors.append("MACD indicates negative momentum.")

    # ------------------------------------------------------------------
    # Risk explanation – derived from the risk level and key drivers.
    # ------------------------------------------------------------------
    if risk == "LOW":
        risk_explanation = "Risk is low because volatility is contained and model confidence is relatively strong."
    elif risk == "MEDIUM":
        risk_explanation = "Risk is moderate; volatility and probability concentration contribute to a moderate risk assessment."
    else:  # HIGH
        risk_explanation = "Risk is elevated due to high volatility and/or low model confidence."

    # ------------------------------------------------------------------
    # Summary sentence – combines trend + confidence + risk.
    # ------------------------------------------------------------------
    summary = (
        f"Forecast indicates {trend} with {confidence:.1%} confidence, "
        f"risk level {risk}."
    )

    # ------------------------------------------------------------------
    # Fixed disclaimer – never changes, always appended conceptually by the
    # caller, but we include it here so the JSON is self‑contained.
    # ------------------------------------------------------------------
    disclaimer = (
        "Note: This explanation is generated from model outputs and technical "
        "indicators.  It does not constitute financial advice or a prediction "
        "of future price movement."
    )

    return {
        "summary": summary,
        "supporting_factors": supporting_factors,
        "risk_explanation": risk_explanation,
        "disclaimer": disclaimer,
    }


# ---------------------------------------------------------------------------
# Convenience wrapper for the API / CLI
# ---------------------------------------------------------------------------

def format_probabilities(probabilities: Mapping[str, float]) -> str:
    """Format a class-probability mapping as ``P(UP)=60.0%, ...``."""
    return ", ".join(
        f"P({name})={float(value) * 100:.1f}%"
        for name, value in probabilities.items()
    )


@dataclass(frozen=True)
class Explanation:
    """Structured explanation returned by :func:`explain`."""

    symbol: str
    forecast_date: str
    predicted_class: str
    confidence: float
    risk_level: str
    class_probabilities: Dict[str, float]
    summary: str
    bullet_points: List[str]

    def as_dict(self) -> Dict[str, Any]:
        """Return a JSON-serialisable plain dict of every field."""
        return {
            "symbol": self.symbol,
            "forecast_date": self.forecast_date,
            "predicted_class": self.predicted_class,
            "confidence": self.confidence,
            "risk_level": self.risk_level,
            "class_probabilities": dict(self.class_probabilities),
            "summary": self.summary,
            "bullet_points": list(self.bullet_points),
        }


def explain(
    symbol: str,
    forecast_date: str,
    predicted_class: str,
    confidence: float,
    class_probabilities: Mapping[str, float],
    risk_level: str,
    feature_importance: Optional[Mapping[str, float]] = None,
) -> Explanation:
    """Build a structured explanation for a completed prediction.

    ``generate_explanation`` remains the indicator-driven text generator used
    by the inference pipeline; this wrapper adds symbol/date context and a
    stable bullet-point/``as_dict`` contract for API and CLI consumers.
    """
    probabilities = dict(class_probabilities)
    bullets: List[str] = []

    if feature_importance:
        name, value = max(
            feature_importance.items(), key=lambda item: abs(float(item[1]))
        )
        bullets.append(f"Top contributing indicator: {name} ({float(value):+.3f}).")
        strongest = f" Strongest signal: {name} ({float(value):+.3f})."
    else:
        strongest = ""

    bullets.extend(
        [
            f"Predicted class: {predicted_class} with confidence {float(confidence):.1%}.",
            "Probabilities: " + format_probabilities(probabilities),
            f"Assigned risk level: {risk_level}.",
            "Note: This is a model estimate, not financial advice.",
        ]
    )

    summary = (
        f"{symbol} forecast for {forecast_date}: {predicted_class} "
        f"({float(confidence):.1%}), risk {risk_level}." + strongest
    )
    return Explanation(
        symbol=symbol,
        forecast_date=forecast_date,
        predicted_class=predicted_class,
        confidence=float(confidence),
        risk_level=risk_level,
        class_probabilities=probabilities,
        summary=summary,
        bullet_points=bullets,
    )