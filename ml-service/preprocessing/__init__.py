"""Preprocessing: raw OHLCV -> cleaned feature tables -> labelled windows.

Pipeline order per stock::

    raw CSV (data/raw/<SYMBOL>.csv)
        -> cleaning.load_and_clean        (schema, dates, pruning)
        -> features.build_features        (indicators, rolling only)
        -> labels.build_labels            (UP / DOWN / SIDEWAYS, forward)
        -> sequences.build_split_sequences(chronological, windowed, per stock)

Only *after* every stock produced its own windows may the caller combine them
(``sequences.combine``).  Never roll a window over concatenated stocks.
"""

from __future__ import annotations

__all__ = ["cleaning", "features", "labels", "sequences"]