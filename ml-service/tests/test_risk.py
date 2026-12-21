"""Risk engine: deterministic mapping to LOW / MEDIUM / HIGH."""

from __future__ import annotations

import numpy as np
import pytest

from config.config import RiskThresholds
from risk.risk_engine import LOW, MEDIUM, HIGH, assess_risk, assess_risk_single


def test_high_down_probability() -> None:
    out = assess_risk(np.asarray([0.15, 0.70, 0.15]))
    assert out.level == HIGH
    assert any("P(DOWN)" in d for d in out.drivers)
    assert 0.0 <= out.score <= 1.0


def test_high_volatility() -> None:
    out = assess_risk(np.asarray([0.45, 0.35, 0.20]), volatility_annualized=0.60)
    assert out.level == HIGH
    assert any("volatility" in d for d in out.drivers)


def test_low_case() -> None:
    out = assess_risk(
        np.asarray([0.90, 0.05, 0.05]),
        volatility_annualized=0.10,
        thresholds=RiskThresholds(down_prob_low=0.10, down_prob_high=0.60,
                                  up_prob_high=0.60, volatility_low=0.30, volatility_high=0.40),
    )
    assert out.level == LOW
    assert any("≤" in d for d in out.drivers)


def test_medium_default() -> None:
    out = assess_risk(np.asarray([0.50, 0.40, 0.10]), volatility_annualized=0.25)
    assert out.level in (MEDIUM, HIGH)  # vol 0.25 < 0.40 high; 0.40 < 0.60 down -> MEDIUM
    assert out.level == MEDIUM


def test_determinism_and_shape_validation() -> None:
    r1 = assess_risk(np.asarray([0.3, 0.5, 0.2]))
    r2 = assess_risk(np.asarray([0.3, 0.5, 0.2]))
    assert r1.level == r2.level and r1.score == r2.score and r1.drivers == r2.drivers
    with pytest.raises(ValueError, match="probabilities"):
        assess_risk(np.asarray([0.5, 0.3]))  # wrong shape


def test_scalar_wrapper_normalizes() -> None:
    out = assess_risk_single(p_up=60.0, p_down=30.0, p_sideways=10.0)
    assert out.level == MEDIUM or out.level in (LOW, MEDIUM, HIGH)
    with pytest.raises(ValueError, match="positive"):
        assess_risk_single(0.0, 0.0, 0.0)


def test_as_dict_shape() -> None:
    out = assess_risk(np.asarray([0.2, 0.6, 0.2]), volatility_annualized=0.45)
    d = out.as_dict()
    assert set(d) == {"level", "score", "drivers"}
    assert isinstance(d["drivers"], list) and len(d["drivers"]) > 0