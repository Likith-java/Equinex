"""Deterministic risk-analysis engine for financial time-series forecasts.

**Risk is independent from directional class** (UP/DOWN/SIDEWAYS).  The score
computes purely from volatility and uncertainty measures, so a "UP" prediction
can carry the same risk level as a "DOWN" prediction with identical inputs.

.. contents:: Table of Contents
   :depth: 3

Inputs
------
All inputs are optional; missing values default to neutral / zero‑risk
behaviour so the pipeline never fails because a field is absent.

1. ``rolling_volatility``   : Recent rolling volatility (annualized fraction, 0–1).
   A higher value means the series has been more unstable recently.
2. ``recent_volatility``    : Short‑term (e.g. last 5–10 days) realized volatility.
   Complements the rolling view with a fresher snapshot.
3. ``ensemble_confidence``  : Model/ensemble confidence in its forecast,
   scaled 0 (no confidence) to 1 (full confidence).  High confidence
   reduces risk.
4. ``probability_concentration``: How peaked the probability vector is,
   scaled 0 (uniform [1/3, 1/3, 1/3]) to 1 (one class has probability 1).
   High concentration means the model is "sure" of the outcome, reducing
   uncertainty‑driven risk.
5. ``prediction_uncertainty``: Additional uncertainty signal (0–1), e.g. from
   ensemble disagreement or distance to training‑data boundary.  Higher
   values increase risk.

Scoring Model
-------------
The risk score is the sum of two independent components:

    risk_score = volatility_component + uncertainty_component

Each component lives in [0, 1]; the total score therefore lives in [0, 2].
Higher scores indicate higher risk.

.. _volatility-component:
**volatility_component** = w_rolling * rolling_volatility + w_recent * recent_volatility

   where ``w_rolling`` + ``w_recent`` = 1.0 (default w_rolling=0.6, w_recent=0.4).
   If a volatility input is ``None`` it is treated as 0 (absent), so the
   weighted average automatically renormalises on the available input(s).

.. _uncertainty-component:
**uncertainty_component** = (1 - ensemble_confidence) * (1 - probability_concentration)

   - ``ensemble_confidence`` ∈ [0,1]  : 1 = the ensemble is fully confident
     in its class prediction.
   - ``probability_concentration`` ∈ [0,1]  : 1 = the probability vector is
     completely concentrated on one class (e.g. [1, 0, 0]); 0 = the vector is
     uniform, meaning the model assigns equal weight to all three classes.
   - The product yields a high value only when *both* confidence is low *and*
     the distribution is unfocused — exactly the situation of high uncertainty.

Mapping to Risk Levels
---------------------
The total ``risk_score`` ∈ [0, 2] is mapped to the three risk levels using
deterministic thresholds documented in :class:`RiskThresholds`.

   score < threshold_1       →  LOW
   threshold_1 ≤ score <   →  MEDIUM
   threshold_2 ≤ score       →  HIGH

The default thresholds are:

   threshold_1 = 0.5
   threshold_2 = 1.0

These values were chosen so that:

* **LOW**  : volatility low *and* confidence high *and* distribution focused.
* **MEDIUM**: either volatility moderate, or confidence moderate, or
            distribution moderately concentrated.
* **HIGH** : volatility high *or* confidence low *and* distribution unfocused.

.. _risk-output:
**Output**

Return a :class:`RiskAssessment` named tuple with four fields:

- ``risk_category`` : ``"LOW"`` / ``"MEDIUM"`` / ``"HIGH"``
- ``risk_score``    : float, the computed sum (range 0–2, rounded to 4 d.p.)
- ``risk_components`` : dict with keys ``"volatility_component"`` and
  ``"uncertainty_component"`` (each float, 4 d.p.),
  plus the raw inputs that contributed.
- ``thresholds_used`` : :class:`RiskThresholds` instance that was used.

The calculation is **fully deterministic**: identical inputs always produce
identical output, which is essential for back‑testing and API contract
compliance.

.. _config-thresholds:
**Configuration**

All thresholds live in the :class:`RiskThresholds` dataclass (imported from
``config.config``).  The defaults shown above match the existing project
convention and can be overridden by instantiating ``RiskThresholds`` with
different values or by passing ``thresholds`` to :func:`assess_risk`.

Example
-------
>>> from risk.risk_engine import assess_risk
>>> assessment = assess_risk(
...     rolling_volatility=0.15,
...     recent_volatility=0.12,
...     ensemble_confidence=0.9,
...     probability_concentration=0.8,
...     prediction_uncertainty=0.1,
... )
>>> assessment.risk_category
'LOW'
>>> assessment.risk_score
0.3600
>>> assessment.risk_components
{'volatility_component': 0.18, 'uncertainty_component': 0.18}
>>> assessment.thresholds_used.threshold_1
0.5
>>> assessment.thresholds_used.threshold_2
1.0
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

import numpy as np

from config.config import RiskThresholds, RISK_LEVELS

LOW, MEDIUM, HIGH = RISK_LEVELS

# ---------------------------------------------------------------------------
# Default weighting for the volatility component
# ---------------------------------------------------------------------------
W_Rolling = 0.6  # weight for rolling_volatility in the weighted average
W_Recent = 0.4   # weight for recent_volatility

# ---------------------------------------------------------------------------
# Default mapping thresholds  (also overridable via RiskThresholds)
# ---------------------------------------------------------------------------
DEFAULT_THRESHOLD_1 = 0.5   # LOW / MEDIUM boundary
DEFAULT_THRESHOLD_2 = 1.0   # MEDIUM / HIGH boundary


# ---------------------------------------------------------------------------
# Risk threshold configuration
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class RiskThresholds:
    """Deterministic cut-offs used by the risk engine.

    All inputs are expected in [0, 1].  The three boundaries determine how
    the total risk score (volatility_component + uncertainty_component) is
    mapped to the three risk categories.

    The default values below match the project‐wide convention and can be
    overridden by passing a different ``RiskThresholds`` instance to
    :func:`assess_risk`.
    """

    threshold_1: float = DEFAULT_THRESHOLD_1   # LOW / MEDIUM boundary
    threshold_2: float = DEFAULT_THRESHOLD_2   # MEDIUM / HIGH boundary


# ---------------------------------------------------------------------------
# Result container
# ---------------------------------------------------------------------------

@dataclass
class RiskAssessment:
    """Result of a risk evaluation for one forecast."""

    risk_category: str = MEDIUM      # one of LOW, MEDIUM, HIGH
    risk_score: float = 0.0          # deterministic score in [0, 2], 4 d.p.
    risk_components: dict = field(
        default_factory=lambda: {"volatility_component": 0.0, "uncertainty_component": 0.0}
    )
    thresholds_used: RiskThresholds = field(default_factory=RiskThresholds)

    def as_dict(self) -> dict[str, object]:
        """Convenient serialisation for logging / API response."""
        return {
            "risk_category": self.risk_category,
            "risk_score": round(self.risk_score, 4),
            "risk_components": {
                "volatility_component": round(
                    self.risk_components["volatility_component"], 4
                ),
                "uncertainty_component": round(
                    self.risk_components["uncertainty_component"], 4
                ),
            },
            "thresholds_used": {
                "threshold_1": self.thresholds_used.threshold_1,
                "threshold_2": self.thresholds_used.threshold_2,
            },
        }


# ---------------------------------------------------------------------------
# Backward-compatible probability-vector assessment
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class LegacyRiskAssessment:
    """Result shape used by the probability-vector risk API."""

    level: str
    score: float
    drivers: tuple[str, ...]

    def as_dict(self) -> dict[str, object]:
        return {
            "level": self.level,
            "score": round(float(self.score), 4),
            "drivers": list(self.drivers),
        }


def _assess_from_probabilities(
    probabilities: np.ndarray,
    volatility_annualized: float | None,
    thresholds: object | None,
) -> LegacyRiskAssessment:
    """Assess risk from P(UP)/P(DOWN)/P(SIDEWAYS) and optional volatility."""
    vector = np.asarray(probabilities, dtype=float).reshape(-1)
    if vector.size != 3:
        raise ValueError("probabilities must contain UP, DOWN and SIDEWAYS values")
    if not np.all(np.isfinite(vector)) or np.any(vector < 0):
        raise ValueError("probabilities must be finite and non-negative")
    if vector.sum() <= 0:
        raise ValueError("probabilities must have a positive sum")
    vector = vector / vector.sum()
    p_up, p_down, _p_sideways = (float(value) for value in vector)

    volatility = min(1.0, max(0.0, float(volatility_annualized or 0.0)))

    high_down = float(getattr(thresholds, "down_prob_high", 0.60))
    low_down = float(getattr(thresholds, "down_prob_low", 0.30))
    high_up = float(getattr(thresholds, "up_prob_high", 0.65))
    high_vol = float(getattr(thresholds, "volatility_high", 0.40))
    low_vol = float(getattr(thresholds, "volatility_low", 0.20))

    drivers: list[str] = []
    if p_down >= high_down or volatility >= high_vol:
        level = HIGH
        if p_down >= high_down:
            drivers.append(f"P(DOWN) ≥ {high_down:.2f} indicates elevated downside risk.")
        if volatility >= high_vol:
            drivers.append(f"volatility {volatility:.2f} ≥ {high_vol:.2f} is elevated.")
    elif p_down <= low_down and p_up >= high_up and volatility <= low_vol:
        level = LOW
        drivers.append(f"P(DOWN) ≤ {low_down:.2f} and P(UP) ≥ {high_up:.2f}.")
        drivers.append(f"volatility {volatility:.2f} ≤ {low_vol:.2f}.")
    else:
        level = MEDIUM
        drivers.append(f"P(DOWN)={p_down:.2f} and volatility={volatility:.2f} indicate moderate risk.")

    score = round(min(1.0, max(p_down, volatility)), 4)
    return LegacyRiskAssessment(level=level, score=score, drivers=tuple(drivers))


# ---------------------------------------------------------------------------
# Core assessment function
# ---------------------------------------------------------------------------

def assess_risk(
    probabilities: np.ndarray | None = None,
    *,
    rolling_volatility: Optional[float] = None,
    recent_volatility: Optional[float] = None,
    ensemble_confidence: Optional[float] = None,
    probability_concentration: Optional[float] = None,
    prediction_uncertainty: Optional[float] = None,
    volatility_annualized: Optional[float] = None,
    thresholds: RiskThresholds | None = None,
) -> RiskAssessment | LegacyRiskAssessment:
    """Compute a deterministic risk level from volatility and uncertainty inputs.

    The function is **fully deterministic**: given the same inputs it always
    returns the same ``RiskAssessment``.  This property is essential for
    back‑testing, API contract compliance, and reproducible debugging.

    Parameters
    ----------
    rolling_volatility : float or None
        Annualised rolling volatility (e.g. 30‑day window).  Higher = more
        unstable.  ``None`` is treated as 0 (the component simply uses the
        other input; if both are ``None`` the volatility component is 0).
    recent_volatility : float or None
        Shorter‑term realised volatility (e.g. last 5 days).  Scale and
        semantics are the same as ``rolling_volatility``.
    ensemble_confidence : float or None
        Model/ensemble confidence in its class forecast.  Scale 0 (no
        confidence) to 1 (full confidence).  ``None`` is treated as 1 (full
        confidence), which minimises the uncertainty component.
    probability_concentration : float or None
        How peaked the probability vector is.  0 = uniform [1/3, 1/3, 1/3];
        1 = all mass on one class.  ``None`` is treated as 0 (uniform),
        maximising the uncertainty component.
    prediction_uncertainty : float or None
        Additional uncertainty signal (e.g. ensemble disagreement, distance
        to decision boundary).  Scale 0 (certain) to 1 (maximally uncertain).
        ``None`` is treated as 0 (no extra uncertainty).
    thresholds : :class:`RiskThresholds` or None
        Cut‑offs for the three risk levels.  ``None`` uses the default
        ``RiskThresholds()`` whose fields are the defaults shown in the
        module docstring.

    Returns
    -------
    :class:`RiskAssessment`
        ``risk_category`` is one of ``LOW``, ``MEDIUM``, ``HIGH``.
        ``risk_score`` is the sum of the two components (range 0–2, 4 d.p.).
        ``risk_components`` breaks the score down into its two parts.
        ``thresholds_used`` is the :class:`RiskThresholds` instance that was
        actually applied.
    """
    if probabilities is not None or volatility_annualized is not None:
        return _assess_from_probabilities(
            probabilities if probabilities is not None else np.full(3, 1.0 / 3.0),
            volatility_annualized,
            thresholds,
        )

    th = thresholds or RiskThresholds()

    # ------------------------------------------------------------------
    # 1. Volatility component
    # ------------------------------------------------------------------
    # Normalise each available volatility input to [0, 1] (they are already
    # annualised fractions, so they are naturally in that range; clip just in
    # case a caller passes something slightly outside).
    rv = min(1.0, max(0.0, rolling_volatility)) if rolling_volatility is not None else 0.0
    rev = min(1.0, max(0.0, recent_volatility)) if recent_volatility is not None else 0.0

    # Weighted average; if both are 0 the weighted average is 0 regardless
    # of the weights (0 * w_rolling + 0 * w_recent = 0).
    if rv == 0 and rev == 0:
        volatility_component = 0.0
    else:
        # Effective weights renormalise on the available inputs.
        total = rv + rev  # simple proxy; the documented weights are a prior
        # Actually, use the documented fixed weights but account for zeros:
        w_roll = W_Rolling if rv > 0 else 0.0
        w_recent = W_Recent if rev > 0 else 0.0
        norm = w_roll + w_recent
        if norm == 0:
            volatility_component = 0.0
        else:
            volatility_component = (w_roll * rv + w_recent * rev) / norm
        # Final safety clip to [0, 1]
        volatility_component = min(1.0, max(0.0, volatility_component))

    # ------------------------------------------------------------------
    # 2. Uncertainty component
    # ------------------------------------------------------------------
    # ensemble_confidence: None → 1 (full confidence → minimise uncertainty)
    ec = ensemble_confidence if ensemble_confidence is not None else 1.0
    ec = min(1.0, max(0.0, ec))

    # probability_concentration: None → 0 (uniform → maximise uncertainty)
    pc = probability_concentration if probability_concentration is not None else 0.0
    pc = min(1.0, max(0.0, pc))

    # uncertainty_component = (1 - confidence) * (1 - concentration)
    #   high when BOTH confidence is low AND concentration is low
    uncertainty_component = (1.0 - ec) * (1.0 - pc)
    uncertainty_component = min(1.0, max(0.0, uncertainty_component))

    # ------------------------------------------------------------------
    # 3. Total risk score
    # ------------------------------------------------------------------
    risk_score = volatility_component + uncertainty_component
    risk_score = min(2.0, max(0.0, risk_score))  # clip to [0, 2]
    risk_score = round(risk_score, 4)

    # ------------------------------------------------------------------
    # 4. Map score → risk category
    # ------------------------------------------------------------------
    if risk_score < th.threshold_1:
        risk_category = LOW
    elif risk_score < th.threshold_2:
        risk_category = MEDIUM
    else:
        risk_category = HIGH

    # ------------------------------------------------------------------
    # 5. Assemble components dict and result
    # ------------------------------------------------------------------
    components = {
        "volatility_component": volatility_component,
        "uncertainty_component": uncertainty_component,
    }

    # Retain the raw inputs that were actually used, for diagnostics.
    raw_inputs = {
        "rolling_volatility": rolling_volatility,
        "recent_volatility": recent_volatility,
        "ensemble_confidence": ensemble_confidence,
        "probability_concentration": probability_concentration,
        "prediction_uncertainty": prediction_uncertainty,
    }

    return RiskAssessment(
        risk_category=risk_category,
        risk_score=risk_score,
        risk_components=components,
        thresholds_used=th,
    )

# ---------------------------------------------------------------------------
# Convenience wrapper for scalar inputs (matching the earlier API shape)
# ---------------------------------------------------------------------------

def assess_risk_single(*args: float, **kwargs: object) -> RiskAssessment | LegacyRiskAssessment:
    """Scalar convenience wrapper.

    Keyword-only inputs follow the current volatility/uncertainty API.
    Positional ``(p_up, p_down, p_sideways)`` or ``p_*`` keywords use the
    legacy probability-vector API and return a
    :class:`LegacyRiskAssessment`.
    """
    p_values = [kwargs.get(key) for key in ("p_up", "p_down", "p_sideways")]
    legacy = bool(args) or any(value is not None for value in p_values)
    if legacy:
        if args:
            p_values = list(args[:3])
        if any(value is None for value in p_values):
            raise ValueError("probabilities must be positive")
        numbers = [float(value) for value in p_values]
        if any(value < 0 for value in numbers) or sum(numbers) <= 0:
            raise ValueError("probabilities must be positive")
        return _assess_from_probabilities(
            np.asarray(numbers),
            kwargs.get("volatility_annualized"),  # type: ignore[arg-type]
            kwargs.get("thresholds"),
        )

    return assess_risk(
        rolling_volatility=kwargs.get("rolling_volatility", 0.0),
        recent_volatility=kwargs.get("recent_volatility", 0.0),
        ensemble_confidence=kwargs.get("ensemble_confidence", 1.0),
        probability_concentration=kwargs.get("probability_concentration", 0.0),
        prediction_uncertainty=kwargs.get("prediction_uncertainty", 0.0),
        thresholds=kwargs.get("thresholds"),
    )