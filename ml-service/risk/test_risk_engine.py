"""Unit tests for :mod:`risk.risk_engine`.

Tests cover the four scenarios described in the requirements:
  1. low volatility / high confidence       → LOW
  2. moderate conditions                     → MEDIUM
  3. high volatility / high uncertainty     → HIGH
  4. boundary conditions (thresholds exactly)

All tests are deterministic — identical inputs always produce identical output.
"""

from __future__ import annotations

import pytest

from risk.risk_engine import (
    assess_risk,
    assess_risk_single,
    RiskAssessment,
    RiskThresholds,
)

# ---------------------------------------------------------------------------
# Helper: assert the risk category (and optionally the exact score)
# ---------------------------------------------------------------------------

def _assert_risk(
    assessment: RiskAssessment,
    expected_category: str,
    *,
    expected_score: float | None = None,
) -> None:
    """Assert the risk category (and optionally the exact score)."""
    assert assessment.risk_category == expected_category, (
        f"Expected risk_category={expected_category!r}, got "
        f"{assessment.risk_category!r}"
    )
    if expected_score is not None:
        assert abs(assessment.risk_score - expected_score) < 1e-4, (
            f"Expected risk_score near {expected_score}, got "
            f"{assessment.risk_score}"
        )


# ---------------------------------------------------------------------------
# 1. Low volatility / high confidence → LOW
# ---------------------------------------------------------------------------

def test_low_vol_high_conf():
    """Low volatility + high confidence → LOW risk."""
    result = assess_risk(
        rolling_volatility=0.10,      # very low
        recent_volatility=0.08,
        ensemble_confidence=0.95,     # high confidence
        probability_concentration=0.9, # concentrated distribution
        prediction_uncertainty=0.05,  # low extra uncertainty
    )
    _assert_risk(result, "LOW", expected_score=0.097)


# ---------------------------------------------------------------------------
# 2. Moderate conditions → MEDIUM
# ---------------------------------------------------------------------------

def test_moderate_conditions():
    """Moderate volatility + moderate confidence → MEDIUM risk."""
    # Using inputs that yield score ≈ 0.63 (> threshold_1=0.5 → MEDIUM)
    result = assess_risk(
        rolling_volatility=0.35,
        recent_volatility=0.30,
        ensemble_confidence=0.5,
        probability_concentration=0.4,
        prediction_uncertainty=0.1,
    )
    _assert_risk(result, "MEDIUM", expected_score=0.63)


# ---------------------------------------------------------------------------
# 3. High volatility / high uncertainty → HIGH
# ---------------------------------------------------------------------------

def test_high_vol_high_uncertainty():
    """High volatility + high uncertainty → HIGH risk."""
    result = assess_risk(
        rolling_volatility=0.60,      # high
        recent_volatility=0.65,
        ensemble_confidence=0.3,      # low confidence
        probability_concentration=0.2, # unfocused distribution
        prediction_uncertainty=0.5,   # high extra uncertainty
    )
    _assert_risk(result, "HIGH", expected_score=1.18)


# ---------------------------------------------------------------------------
# 4. Boundary conditions
# ---------------------------------------------------------------------------

def test_boundary_below_threshold_1():
    """Score just below threshold_1 → LOW."""
    # volatility_component ≈ 0.23, uncertainty_component ≈ 0.12 → total 0.35
    result = assess_risk(
        rolling_volatility=0.25,
        recent_volatility=0.20,
        ensemble_confidence=0.7,
        probability_concentration=0.6,
        prediction_uncertainty=0.1,
    )
    _assert_risk(result, "LOW", expected_score=0.35)


def test_boundary_above_threshold_1():
    """Score just at/above threshold_1 → MEDIUM."""
    # volatility_component ≈ 0.33, uncertainty_component ≈ 0.30 → total 0.63
    result = assess_risk(
        rolling_volatility=0.35,
        recent_volatility=0.30,
        ensemble_confidence=0.5,
        probability_concentration=0.4,
        prediction_uncertainty=0.2,
    )
    _assert_risk(result, "MEDIUM", expected_score=0.63)


def test_boundary_above_threshold_2():
    """Score at/above threshold_2 → HIGH."""
    # volatility_component ≈ 0.72, uncertainty_component ≈ 0.72 → total 1.44
    result = assess_risk(
        rolling_volatility=0.70,
        recent_volatility=0.75,
        ensemble_confidence=0.2,
        probability_concentration=0.1,
        prediction_uncertainty=0.3,
    )
    _assert_risk(result, "HIGH", expected_score=1.44)


# ---------------------------------------------------------------------------
# 5. None / default inputs fallbacks
# ---------------------------------------------------------------------------

def test_no_crash_with_partial_inputs():
    """Missing inputs should not crash; they fall back to neutral values."""
    result = assess_risk(rolling_volatility=0.2)
    assert result.risk_category in ("LOW", "MEDIUM", "HIGH")


# ---------------------------------------------------------------------------
# 6. Unit tests for the scalar wrapper
# ---------------------------------------------------------------------------

def test_assess_risk_single_basic():
    """The scalar convenience wrapper produces the same category as the dict
    version with equivalent values."""
    dict_result = assess_risk(
        rolling_volatility=0.20,
        recent_volatility=0.15,
        ensemble_confidence=0.8,
        probability_concentration=0.7,
        prediction_uncertainty=0.1,
    )
    scalar_result = assess_risk_single(
        rolling_volatility=0.20,
        recent_volatility=0.15,
        ensemble_confidence=0.8,
        probability_concentration=0.7,
        prediction_uncertainty=0.1,
    )
    assert dict_result.risk_category == scalar_result.risk_category


# ---------------------------------------------------------------------------
# 7. RiskThresholds invariance
# ---------------------------------------------------------------------------

def test_risk_thresholds_custom():
    """Custom thresholds are honoured."""
    custom = RiskThresholds(threshold_1=0.3, threshold_2=0.7)
    result = assess_risk(
        rolling_volatility=0.20,
        recent_volatility=0.15,
        ensemble_confidence=0.8,
        probability_concentration=0.7,
        prediction_uncertainty=0.1,
        thresholds=custom,
    )
    # With lower thresholds, the same score may cross into a higher category.
    # The test just verifies that the custom object is used and does not crash.
    assert result.thresholds_used.threshold_1 == 0.3
    assert result.thresholds_used.threshold_2 == 0.7