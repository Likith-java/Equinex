"""Leakage-safe chronological dataset builder.

Builds a supervised (X, y) dataset from a fully-prepared per-stock frame
(cleaned OHLCV + causal features + three-class target) and splits it
chronologically into train / validation / test.

Pipeline position::

    cleaning.load_and_clean
        -> features.build_features        (causal indicators only)
        -> labels.create_target_labels    (forward target, supervision only)
        -> dataset_builder.build_dataset  (chronological split + train-only scale)
        -> sequences.build_split_sequences (optional windowing)

Load-bearing guarantees
-----------------------
* The frame is sorted by ``date_column`` and split by position, never shuffled.
* Strict date separation is enforced::

      max(train_date) < min(validation_date) < min(test_date)

* All preprocessing/scaling parameters (per-feature mean and std) are fit on
  ``train`` only. Validation and test are transformed with those same parameters
  and never influence them.
* ``target_column`` is never allowed inside ``feature_columns`` (target-as-feature
  leakage is rejected explicitly).
* Test data is never used to choose hyperparameters, thresholds, architecture or
  ensemble weights: this module produces splits and metadata only, and performs
  no model selection.  Downstream code must treat the test fold as hold-out.

The result is an immutable :class:`DatasetSplit` so downstream training code
cannot reorder or mutate the folds accidentally.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Iterable

import numpy as np
import pandas as pd

from config.config import SUPPORTED_CLASSES
from preprocessing.sequences import split_frame_by_ratio

CLASS_TO_INDEX: dict[str, int] = {name: i for i, name in enumerate(SUPPORTED_CLASSES)}
INDEX_TO_CLASS: dict[int, str] = {i: name for i, name in enumerate(SUPPORTED_CLASSES)}

DATASET_SCHEMA_VERSION = "1.0"

# Target-column names that must never be offered as features.  This is a
# deliberate, explicit guard against target-as-feature leakage.
TARGET_LIKE_COLUMNS = {"target", "label", "forward_return"}


# ---------------------------------------------------------------------------
# scaler (train-only, zero-dependency)
# ---------------------------------------------------------------------------

class _TrainOnlyScaler:
    """Standardize features using statistics learned from the train fold only.

    ``fit`` must be called on train data; ``transform`` applies the same
    parameters to any fold.  Zero-variance features are left unscaled (std -> 1.0)
    so they are not destroyed and no NaN is introduced.
    """

    def __init__(self) -> None:
        self.mean_: np.ndarray | None = None
        self.std_: np.ndarray | None = None
        self.n_features: int | None = None

    def fit(self, X: np.ndarray) -> "_TrainOnlyScaler":
        X = np.asarray(X, dtype=np.float64)
        self.n_features = X.shape[1]
        self.mean_ = X.mean(axis=0)
        std = X.std(axis=0)
        self.std_ = np.where(std == 0.0, 1.0, std)
        return self

    def transform(self, X: np.ndarray) -> np.ndarray:
        if self.mean_ is None or self.std_ is None:
            raise RuntimeError("scaler has not been fit; call fit on train data first")
        X = np.asarray(X, dtype=np.float64)
        if X.shape[1] != self.n_features:
            raise ValueError(
                f"expected {self.n_features} feature columns, got {X.shape[1]}"
            )
        return (X - self.mean_) / self.std_

    def fit_transform(self, X: np.ndarray) -> np.ndarray:
        self.fit(X)
        return self.transform(X)

    def stats(self) -> dict[str, dict[str, float]]:
        """Per-feature mean/std used for the transform (JSON-safe)."""
        if self.mean_ is None:
            return {}
        return {
            f"f{i}": {"mean": float(self.mean_[i]), "std": float(self.std_[i])}
            for i in range(len(self.mean_))
        }


# ---------------------------------------------------------------------------
# container
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class DatasetSplit:
    """Immutable chronological train / validation / test split.

    Attributes
    ----------
    X_train, X_val, X_test:
        float32 arrays of shape ``(n_samples, n_features)``.
    y_train, y_val, y_test:
        int64 class-index arrays of shape ``(n_samples,)``.
    metadata:
        JSON-safe dict with date ranges, sample counts, class distributions and
        leakage guarantees.
    """

    X_train: np.ndarray
    X_val: np.ndarray
    X_test: np.ndarray
    y_train: np.ndarray
    y_val: np.ndarray
    y_test: np.ndarray
    metadata: dict

    @property
    def splits(self) -> tuple[tuple[np.ndarray, np.ndarray], ...]:
        """Ordered ``((X_train, y_train), (X_val, y_val), (X_test, y_test))``.

        Exposed as a fixed ordered tuple to discourage downstream code from
        reordering or shuffling the folds.
        """
        return (
            (self.X_train, self.y_train),
            (self.X_val, self.y_val),
            (self.X_test, self.y_test),
        )

    @property
    def n_train(self) -> int:
        return int(len(self.y_train))

    @property
    def n_val(self) -> int:
        return int(len(self.y_val))

    @property
    def n_test(self) -> int:
        return int(len(self.y_test))


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------

def _class_distribution(y: np.ndarray) -> dict:
    """Per-class count/percentage over a label array (class indices)."""
    total = int(len(y))
    classes: dict[str, dict] = {}
    for name in SUPPORTED_CLASSES:
        idx = CLASS_TO_INDEX[name]
        count = int((y == idx).sum())
        classes[name] = {
            "count": count,
            "percentage": round(count / total * 100.0, 6) if total else 0.0,
        }
    ordered = sorted(
        classes.items(), key=lambda kv: (-kv[1]["count"], SUPPORTED_CLASSES.index(kv[0]))
    )
    majority = ordered[0][0] if ordered else None
    minority = ordered[-1][0] if ordered else None
    nonzero = [c["count"] for c in classes.values() if c["count"] > 0]
    ratio = round(max(nonzero) / min(nonzero), 6) if len(nonzero) >= 2 else None
    return {
        "total": total,
        "classes": classes,
        "imbalance": {
            "ratio": ratio,
            "majority_class": majority,
            "minority_class": minority,
        },
    }


def _date_bounds(frame: pd.DataFrame, date_column: str) -> dict[str, str | None]:
    if len(frame) == 0:
        return {"min": None, "max": None}
    return {
        "min": pd.Timestamp(frame[date_column].min()).strftime("%Y-%m-%d"),
        "max": pd.Timestamp(frame[date_column].max()).strftime("%Y-%m-%d"),
    }


def _is_finite_rowwise(X: np.ndarray) -> np.ndarray:
    return np.isfinite(X).all(axis=1)


# ---------------------------------------------------------------------------
# builder
# ---------------------------------------------------------------------------

def build_dataset(
    df: pd.DataFrame,
    feature_columns: Iterable[str],
    target_column: str = "target",
    date_column: str = "Date",
    train_ratio: float = 0.70,
    val_ratio: float = 0.15,
    test_ratio: float = 0.15,
    scale: bool = True,
) -> DatasetSplit:
    """Build a leakage-safe chronological dataset split.

    Args:
        df: prepared per-stock frame containing ``date_column``, every
            ``feature_columns`` entry and ``target_column``.  Rows must have
            been produced by ``features.build_features`` (causal) and
            ``labels.create_target_labels`` (forward target).  A copy is used;
            the input is not mutated.
        feature_columns: feature column names, in model-input order.  Must not
            include ``target_column`` or any target-like column.
        target_column: name of the class-index target column.
        date_column: name of the date column used for sorting and splitting.
        train_ratio / val_ratio / test_ratio: chronological split fractions
            (must sum to 1).
        scale: if True, standardize features with statistics fit on train only.

    Returns:
        A frozen :class:`DatasetSplit`.

    Raises:
        ValueError: on missing columns, target-as-feature, non-summing ratios,
            unsorted/duplicate dates, or violated strict date ordering.
    """
    feature_columns = list(feature_columns)
    if not feature_columns:
        raise ValueError("feature_columns cannot be empty")

    required = [*feature_columns, target_column, date_column]
    missing = [c for c in required if c not in df.columns]
    if missing:
        raise ValueError(f"dataset builder missing columns: {missing}")

    # Target must never be a feature.
    target_like = [c for c in feature_columns if c.lower() in TARGET_LIKE_COLUMNS]
    if target_like:
        raise ValueError(
            f"target-like columns must not be features (target leakage): {target_like}"
        )
    if target_column in feature_columns:
        raise ValueError(f"target_column '{target_column}' must not be in feature_columns")

    total_ratio = train_ratio + val_ratio + test_ratio
    if not abs(total_ratio - 1.0) < 1e-9:
        raise ValueError(f"split ratios must sum to 1, got {total_ratio:.4f}")
    if train_ratio <= 0 or val_ratio <= 0 or test_ratio <= 0:
        raise ValueError("all split ratios must be > 0")

    # Work on a sorted copy.  Sorting is the single source of chronological order.
    work = df[[date_column] + feature_columns + [target_column]].copy()
    work[date_column] = pd.to_datetime(work[date_column])
    work = work.sort_values(date_column, kind="mergesort").reset_index(drop=True)

    # Strictly increasing dates are required for the strict date-separation
    # invariant (max(train) < min(val) < min(test)).
    dates = work[date_column]
    if dates.duplicated().any():
        dup = dates[dates.duplicated()].iloc[0]
        raise ValueError(
            f"duplicate date '{pd.Timestamp(dup).strftime('%Y-%m-%d')}' prevents "
            "strict chronological separation; deduplicate dates first"
        )
    if not dates.is_monotonic_increasing:
        raise ValueError("dates must be sortable to a strictly increasing sequence")

    n = len(work)
    train_df, val_df, test_df = split_frame_by_ratio(
        work, train_ratio, val_ratio, test_ratio
    )

    def _xy(sub: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
        X = sub[feature_columns].to_numpy(dtype=np.float64)
        y = sub[target_column].to_numpy(dtype=np.float64)
        return X, y

    X_train_raw, y_train_raw = _xy(train_df)
    X_val_raw, y_val_raw = _xy(val_df)
    X_test_raw, y_test_raw = _xy(test_df)

    # Drop rows with NaN target (no supervision truth) or non-finite features.
    # This is a per-row completeness filter, never a target-value filter, so it
    # cannot introduce target leakage.
    def _mask(X: np.ndarray, y: np.ndarray) -> np.ndarray:
        return _is_finite_rowwise(X) & np.isfinite(y)

    train_mask = _mask(X_train_raw, y_train_raw)
    val_mask = _mask(X_val_raw, y_val_raw)
    test_mask = _mask(X_test_raw, y_test_raw)

    dropped = {
        "train": int((~train_mask).sum()),
        "validation": int((~val_mask).sum()),
        "test": int((~test_mask).sum()),
    }

    X_train_raw = X_train_raw[train_mask]
    y_train_raw = y_train_raw[train_mask].astype(np.int64)
    X_val_raw = X_val_raw[val_mask]
    y_val_raw = y_val_raw[val_mask].astype(np.int64)
    X_test_raw = X_test_raw[test_mask]
    y_test_raw = y_test_raw[test_mask].astype(np.int64)

    train_df = train_df.iloc[train_mask].reset_index(drop=True)
    val_df = val_df.iloc[val_mask].reset_index(drop=True)
    test_df = test_df.iloc[test_mask].reset_index(drop=True)

    # Scale: fit on train only, transform all folds with train parameters.
    scaler = _TrainOnlyScaler()
    if scale:
        X_train = scaler.fit_transform(X_train_raw).astype(np.float32)
        X_val = scaler.transform(X_val_raw).astype(np.float32)
        X_test = scaler.transform(X_test_raw).astype(np.float32)
    else:
        X_train = X_train_raw.astype(np.float32)
        X_val = X_val_raw.astype(np.float32)
        X_test = X_test_raw.astype(np.float32)

    # Enforce strict date separation after any row drops.
    def _bounds(sub: pd.DataFrame) -> dict[str, str | None]:
        return _date_bounds(sub, date_column)

    train_bounds = _bounds(train_df)
    val_bounds = _bounds(val_df)
    test_bounds = _bounds(test_df)

    def _date(s):
        return None if s is None else pd.Timestamp(s)

    if (
        train_bounds["max"] is not None
        and val_bounds["min"] is not None
        and _date(train_bounds["max"]) >= _date(val_bounds["min"])
    ):
        raise ValueError(
            f"strict date ordering violated: max(train)={train_bounds['max']} "
            f">= min(validation)={val_bounds['min']}"
        )
    if (
        val_bounds["max"] is not None
        and test_bounds["min"] is not None
        and _date(val_bounds["max"]) >= _date(test_bounds["min"])
    ):
        raise ValueError(
            f"strict date ordering violated: max(validation)={val_bounds['max']} "
            f">= min(test)={test_bounds['min']}"
        )

    metadata = {
        "schema_version": DATASET_SCHEMA_VERSION,
        "builder": "preprocessing.dataset_builder.build_dataset",
        "chronological": True,
        "shuffle": False,
        "scaler_fit_on": "train_only" if scale else "none",
        "ratios": {
            "train": train_ratio,
            "validation": val_ratio,
            "test": test_ratio,
        },
        "date_column": date_column,
        "target_column": target_column,
        "feature_columns": feature_columns,
        "n_rows_total": int(n),
        "n_rows_after_drop": {
            "train": int(len(y_train_raw)),
            "validation": int(len(y_val_raw)),
            "test": int(len(y_test_raw)),
        },
        "dropped_nonfinite_or_nan_target_rows": dropped,
        "date_ranges": {
            "train": _date_bounds(train_df, date_column),
            "validation": _date_bounds(val_df, date_column),
            "test": _date_bounds(test_df, date_column),
        },
        "boundaries": {
            "train_max_date": _date_bounds(train_df, date_column)["max"],
            "val_min_date": _date_bounds(val_df, date_column)["min"],
            "val_max_date": _date_bounds(val_df, date_column)["max"],
            "test_min_date": _date_bounds(test_df, date_column)["min"],
        },
        "strict_date_ordering": (
            (train_bounds["max"] is None or val_bounds["min"] is None
             or _date(train_bounds["max"]) < _date(val_bounds["min"]))
            and (val_bounds["max"] is None or test_bounds["min"] is None
                 or _date(val_bounds["max"]) < _date(test_bounds["min"]))
        ),
        "class_distribution": {
            "train": _class_distribution(y_train_raw),
            "validation": _class_distribution(y_val_raw),
            "test": _class_distribution(y_test_raw),
        },
        "feature_stats": (
            {
                name: {"mean": float(scaler.mean_[i]), "std": float(scaler.std_[i])}
                for i, name in enumerate(feature_columns)
            }
            if scale
            else {}
        ),
        "leakage_guarantees": {
            "target_not_in_features": True,
            "target_column_excluded": target_column,
            "scaler_fit_on_train_only": scale,
            "val_test_transformed_with_train_params": scale,
            "no_future_feature_recomputation": True,
            "test_not_used_for_model_selection": True,
            "no_shuffle": True,
        },
    }

    split = DatasetSplit(
        X_train=X_train,
        X_val=X_val,
        X_test=X_test,
        y_train=y_train_raw,
        y_val=y_val_raw,
        y_test=y_test_raw,
        metadata=metadata,
    )

    _print_summary(split)
    return split


# ---------------------------------------------------------------------------
# reporting
# ---------------------------------------------------------------------------

def _print_summary(split: DatasetSplit) -> None:
    m = split.metadata
    dr = m["date_ranges"]
    cd = m["class_distribution"]

    def _dist(fold: str) -> str:
        parts = []
        for name in SUPPORTED_CLASSES:
            c = cd[fold]["classes"][name]
            parts.append(f"{name}={c['count']} ({c['percentage']:.1f}%)")
        return " | ".join(parts)

    print("=== Chronological dataset split (leakage-safe) ===")
    print(f"ratios: train={m['ratios']['train']} val={m['ratios']['validation']} "
          f"test={m['ratios']['test']} | scaler fit on: {m['scaler_fit_on']}")
    print()
    print("Train date range :", dr["train"]["min"], "->", dr["train"]["max"])
    print("Validation date range:", dr["validation"]["min"], "->", dr["validation"]["max"])
    print("Test date range  :", dr["test"]["min"], "->", dr["test"]["max"])
    print()
    print("Sample counts    : train=%d  validation=%d  test=%d" % (
        m["n_rows_after_drop"]["train"],
        m["n_rows_after_drop"]["validation"],
        m["n_rows_after_drop"]["test"],
    ))
    print("Class distributions:")
    print("  train :", _dist("train"))
    print("  val   :", _dist("validation"))
    print("  test  :", _dist("test"))
    imb = {f: cd[f]["imbalance"] for f in ("train", "validation", "test")}
    print("  imbalance ratio (max/min class): train=%s val=%s test=%s" % (
        imb["train"]["ratio"], imb["validation"]["ratio"], imb["test"]["ratio"]
    ))
    print("strict date ordering:", m["strict_date_ordering"])
    print("=" * 50)
