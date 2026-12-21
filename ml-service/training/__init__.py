"""Training namespace for the three sequence classifiers.

Each CLI (``train_cnn.py``, ``train_cnn_lstm.py``, ``train_cnn_gru.py``)
follows the same flow:

1. load centralized config (with per-run CLI overrides),
2. reseed every stochastic dependency from ``RANDOM_SEED``,
3. prepare the windowed, chronologically-split dataset per stock,
4. build/train the model — deferred to the deep-learning stage.

The shared machinery lives in :mod:`training.common`.
"""

from __future__ import annotations

__all__ = ["common"]