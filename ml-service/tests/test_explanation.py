"""Explanation engine: deterministic, number-driven human text."""

from __future__ import annotations

from explanation.explanation_engine import explain, format_probabilities


def test_format_probabilities() -> None:
    text = format_probabilities({"UP": 0.60, "DOWN": 0.25, "SIDEWAYS": 0.15})
    assert "P(UP)=60.0%" in text and "P(DOWN)=25.0%" in text


def test_explain_basic() -> None:
    ex = explain(
        symbol="RELIANCE.NS",
        forecast_date="2026-10-06",
        predicted_class="UP",
        confidence=0.62,
        class_probabilities={"UP": 0.62, "DOWN": 0.28, "SIDEWAYS": 0.10},
        risk_level="MEDIUM",
    )
    assert ex.predicted_class == "UP"
    assert ex.risk_level == "MEDIUM"
    assert "RELIANCE.NS" in ex.summary and "2026-10-06" in ex.summary
    assert len(ex.bullet_points) >= 4
    assert ex.bullet_points[-1].startswith("Note:")


def test_explain_with_feature_importance_orders_by_magnitude() -> None:
    ex = explain(
        symbol="TCS.NS",
        forecast_date="2026-10-06",
        predicted_class="DOWN",
        confidence=0.55,
        class_probabilities={"UP": 0.30, "DOWN": 0.55, "SIDEWAYS": 0.15},
        risk_level="HIGH",
        feature_importance={"rsi_14": 0.20, "macd": -0.50, "momentum_10": 0.05, "volatility_20": -0.10},
    )
    top = [b for b in ex.bullet_points if b.startswith("Top contributing")]
    assert top, "feature importance must surface the top indicators"
    assert "macd" in top[0]  # strongest |weight|
    assert "-0.500" in ex.summary


def test_as_dict_roundtrip() -> None:
    ex = explain("INFY.NS", "2026-10-06", "SIDEWAYS", 0.4,
                 {"UP": 0.3, "DOWN": 0.3, "SIDEWAYS": 0.4}, "LOW")
    d = ex.as_dict()
    assert d["symbol"] == "INFY.NS"
    assert set(d) == {"symbol", "forecast_date", "predicted_class", "confidence",
                      "risk_level", "class_probabilities", "summary", "bullet_points"}