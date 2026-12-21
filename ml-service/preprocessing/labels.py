"""Three-class target construction.

Given the closing price path, the label for bar *t* is the *forward* movement
over the next ``PREDICTION_HORIZON`` trading days::

    fwd_return[t] = close[t+H] / close[t] - 1

        fwd_return >=  up_threshold  ->  UP
        fwd_return <= -down_threshold -> DOWN
        otherwise                     -> SIDEWAYS

Leakage note
------------
The label for bar *t* depends on close[t+H], i.e. on *future* information.
That is by design — labels are supervision targets, not features.  The
leakage invariant that MUST hold is:

* labels never enter feature columns,
* the train/validation/test split is made on the *time index* BEFORE windows
  are generated, so a window in the training fold is built exclusively from
  rows in the training fold (see :mod:`preprocessing.sequences`).

The final ``H`` bars of a series have no label (shifted version is NaN) and
are dropped by the sequence builder, never imputed.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

from config.config import Settings, SUPPORTED_CLASSES

CLASS_TO_INDEX: dict[str, int] = {name: i for i, name in enumerate(SUPPORTED_CLASSES)}
INDEX_TO_CLASS: dict[int, str] = {i: name for i, name in enumerate(SUPPORTED_CLASSES)}

TARGET_SCHEMA_VERSION = "1.0"

# EXPERIMENTAL PARAMETERS -----------------------------------------------------
# prediction_horizon, UP_THRESHOLD and DOWN_THRESHOLD are *project* tuning
# knobs for this experiment, NOT universal financial rules.  There is no
# academically justified default.  They must be re-validated on any new
# instrument, timeframe or market regime, and must NEVER be chosen because
# they produce an attractive class distribution.
TARGET_PARAMETERS_NOTE: str = (
    "prediction_horizon, up_threshold and down_threshold are experimental "
    "project parameters, not universal financial rules.  They were selected "
    "for this specific experiment and must be re-validated for any other "
    "instrument, timeframe or market regime.  Do not choose thresholds to "
    "produce an attractive class distribution."
)

# Target contract ------------------------------------------------------------
# The target column holds the class index for bar *t* derived from
# close[t + prediction_horizon].  It is supervision, never an input feature:
# downstream feature builders (preprocessing.features) and the sequence
# builder (preprocessing.sequences) take explicit feature columns and never
# read this column.


def class_to_index(class_name: str) -> int:
    return CLASS_TO_INDEX[class_name]


def index_to_class(index: int) -> str:
    return INDEX_TO_CLASS[index]


def forward_return(close: pd.Series, horizon: int) -> pd.Series:
    """close.shift(-horizon)/close - 1; NaN for the last ``horizon`` bars."""
    return close.shift(-horizon) / close - 1.0


def label_series(
    forward: pd.Series,
    up_threshold: float,
    down_threshold: float,
) -> pd.Series:
    """Map forward returns to class indices; NaN where return is missing.

    The return is ``float64`` so NaN can express "no truth available" for the
    trailing ``horizon`` bars; everywhere else it is an integer class index in
    ``{UP=0, DOWN=1, SIDEWAYS=2}``.
    """
    labels = pd.Series(CLASS_TO_INDEX["SIDEWAYS"], index=forward.index, dtype="float64")
    labels.loc[forward >= up_threshold] = CLASS_TO_INDEX["UP"]
    labels.loc[forward <= -down_threshold] = CLASS_TO_INDEX["DOWN"]
    labels.loc[forward.isna()] = np.nan
    return labels


def build_labels(
    frame: pd.DataFrame,
    settings: Settings,
    close_column: str = "Close",
) -> pd.DataFrame:
    """Append ``forward_return`` and ``label`` (class index) columns.

    Args:
        frame: cleaned, feature-engineered per-stock frame.  Must contain
            ``close_column``.
        settings: provides ``prediction_horizon``, ``up_threshold`` and
            ``down_threshold``.

    Returns:
        A copy of ``frame`` with two extra columns:

        * ``forward_return`` — float, NaN on the trailing ``H`` bars,
        * ``label`` — int8 class index ``{0=UP, 1=DOWN, 2=SIDEWAYS}``,
          NaN wherever ``forward_return`` is NaN.
    """
    if close_column not in frame.columns:
        raise ValueError(f"label construction requires a '{close_column}' column")
    df = frame.copy()
    fwd = forward_return(df[close_column].astype(float), settings.prediction_horizon)
    df["forward_return"] = fwd
    df["label"] = label_series(fwd, settings.up_threshold, settings.down_threshold)
    return df


@dataclass(frozen=True)
class TargetConfig:
    """Configuration for three-class target generation.

    All three knobs are *experimental project parameters* (see
    TARGET_PARAMETERS_NOTE), not universal financial rules.
    """

    prediction_horizon: int = 5
    """Trading days ahead the target labels the movement of (>= 1)."""

    up_threshold: float = 0.005
    """Forward return >= this fraction -> UP (must be > 0)."""

    down_threshold: float = 0.005
    """Forward return <= -this fraction -> DOWN (must be > 0)."""

    close_column: str = "Close"
    """Source price column."""

    target_column: str = "target"
    """Output class-index column name."""

    def __post_init__(self) -> None:
        if self.prediction_horizon < 1:
            raise ValueError("prediction_horizon must be >= 1")
        if self.up_threshold <= 0 or self.down_threshold <= 0:
            raise ValueError("up_threshold and down_threshold must be > 0")


def _resolve_config(config) -> TargetConfig:
    """Accept a TargetConfig or any object exposing the three target knobs
    (e.g. config.config.Settings) as a TargetConfig."""
    if isinstance(config, TargetConfig):
        return config
    return TargetConfig(
        prediction_horizon=int(config.prediction_horizon),  # type: ignore[attr-defined]
        up_threshold=float(config.up_threshold),  # type: ignore[attr-defined]
        down_threshold=float(config.down_threshold),  # type: ignore[attr-defined]
    )


def _label_distribution(labels: pd.Series) -> dict:
    """Per-class counts/percentages over labelled rows plus imbalance report."""
    labelled = labels.dropna()
    total = int(len(labelled))
    counts = labelled.value_counts().to_dict()

    classes: dict[str, dict] = {}
    nonzero: list[int] = []
    for name in SUPPORTED_CLASSES:
        count = int(counts.get(CLASS_TO_INDEX[name], 0))
        classes[name] = {
            "count": count,
            "percentage": round(count / total * 100.0, 6) if total else 0.0,
        }
        if count > 0:
            nonzero.append(count)

    if total >= 2 and len(nonzero) >= 2:
        ratio = round(max(nonzero) / min(nonzero), 6)
        ratio_defined = True
    else:
        ratio = None
        ratio_defined = False

    ordered = sorted(classes.items(), key=lambda kv: (-kv[1]["count"], SUPPORTED_CLASSES.index(kv[0])))
    majority = ordered[0][0] if ordered else None
    minority = ordered[-1][0] if ordered and ratio_defined else None

    return {
        "total_labelled": total,
        "classes": classes,
        "imbalance": {
            "ratio": ratio,
            "ratio_defined": ratio_defined,
            "majority_class": majority,
            "minority_class": minority,
        },
    }


def _target_metadata(
    cfg: TargetConfig,
    close_column: str,
    target_column: str,
    labels: pd.Series,
    frame_index_dates: pd.Series | None,
) -> dict:
    """Machine-readable target-generation provenance (JSON-safe)."""
    n = int(len(labels))
    unlabelled_mask = labels.isna()
    n_unlabelled = int(unlabelled_mask.sum())

    if frame_index_dates is not None:
        unlabelled_positions = [str(d) for d in frame_index_dates[unlabelled_mask].tolist()]
    else:
        unlabelled_positions = [int(i) for i in labels.index[unlabelled_mask].tolist()]

    return {
        "schema_version": TARGET_SCHEMA_VERSION,
        "prediction_horizon": cfg.prediction_horizon,
        "up_threshold": cfg.up_threshold,
        "down_threshold": cfg.down_threshold,
        "close_column": close_column,
        "target_column": target_column,
        "classes": list(SUPPORTED_CLASSES),
        "class_to_index": dict(CLASS_TO_INDEX),
        "n_rows": n,
        "n_labelled": int(n - n_unlabelled),
        "n_unlabelled": n_unlabelled,
        "unlabelled_positions": unlabelled_positions,
        "unlabelled_reason": (
            f"close[t + {cfg.prediction_horizon}] is unavailable for the final "
            f"{cfg.prediction_horizon} rows; those rows are NaN, never labelled"
        ),
        "target_is_feature": False,
        "future_return_used_as_feature": False,
        "parameters_note": TARGET_PARAMETERS_NOTE,
    }


def create_target_labels(
    df: pd.DataFrame,
    config,
    close_column: str = "Close",
    target_column: str = "target",
) -> tuple[pd.DataFrame, dict, dict]:
    """Build the three-class target and report its distribution + metadata.

    For each bar ``t``::

        future_return = close[t + prediction_horizon] / close[t] - 1

        future_return >=  up_threshold      -> UP
        future_return <= -down_threshold    -> DOWN
        otherwise                           -> SIDEWAYS

    Args:
        df: cleaned per-stock frame (chronologically sorted) containing
            ``close_column``.  A copy is returned; the input is not mutated.
        config: object exposing ``prediction_horizon``, ``up_threshold`` and
            ``down_threshold`` (e.g. ``config.config.Settings`` or
            :class:`TargetConfig`).  These are experimental project parameters.
        close_column: source price column.
        target_column: name of the emitted class-index column.

    Returns:
        (labelled_df, label_distribution, metadata)

        * ``labelled_df`` — copy of ``df`` with one new column
          ``target_column`` holding class indices
          ``{UP=0, DOWN=1, SIDEWAYS=2}``; ``NaN`` where the forward return is
          undefined (the final ``prediction_horizon`` rows).  No
          ``forward_return`` column is emitted, so future returns can never
          be consumed as model features.
        * ``label_distribution`` — per-class counts/percentages over labelled
          rows plus an imbalance report (ratio, majority/minority class).
        * ``metadata`` — target-generation parameters and provenance,
          including :data:`TARGET_PARAMETERS_NOTE`.

    Leakage guarantees:
        * The target column is supervision only; feature builders never read
          it (see ``preprocessing.features`` and ``preprocessing.sequences``).
        * Rows without future data receive ``NaN`` — never an incorrect class.
    """
    cfg = _resolve_config(config)

    if close_column not in df.columns:
        raise ValueError(f"target construction requires a '{close_column}' column")

    close = df[close_column].astype(float)
    fwd = forward_return(close, cfg.prediction_horizon)
    labels = label_series(fwd, cfg.up_threshold, cfg.down_threshold)

    out = df.copy()
    out[target_column] = labels

    distribution = _label_distribution(labels)
    date_series = df["Date"] if "Date" in df.columns else None
    metadata = _target_metadata(cfg, close_column, target_column, labels, date_series)

    return out, distribution, metadata