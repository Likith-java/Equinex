"""Evaluation: metrics and plots for the sequence classifiers.

Metrics are pure NumPy functions over (y_true, y_pred) — no model, no network,
no fabricated numbers.  Plots are optional (require ``matplotlib``) and are
only produced when called explicitly.
"""

from __future__ import annotations

__all__ = ["metrics", "plots"]