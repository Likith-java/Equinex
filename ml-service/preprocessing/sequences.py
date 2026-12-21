"""Window / sequence construction for the time-series models.

This module is where the project's most important ML rule is enforced:

    NEVER generate windows across different stocks.

Concretely:

* ``build_sequences`` receives ONE stock's table and a symbol; every window it
  returns lies entirely inside that stock's rows.
* ``combine`` is the *only* place where per-stock outputs may be joined, and it
  is called AFTER windows exist.  Each sample still carries its ``symbol``.
* The chronological split (train / validation / test) is applied to each
  stock's row-sorted table BEFORE windowing, so no window ever spans a split
  boundary and no train sample is duplicated into validation/test (overlapping
  windows are all inside a single fold).

Splits are deliberately **not** random.  Any later pipeline that shuffles must
shuffle *within* a fold only (e.g. per-batch sampling during training).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable

import numpy as np
import pandas as pd

from config.config import Settings, SUPPORTED_CLASSES

CLASS_TO_INDEX: dict[str, int] = {name: i for i, name in enumerate(SUPPORTED_CLASSES)}
INDEX_TO_CLASS: dict[int, str] = {i: name for i, name in enumerate(SUPPORTED_CLASSES)}


@dataclass
class SplitData:
    """Feature tensors, targets and metadata for one fold of one stock."""

    X: np.ndarray          # shape (n_samples, window_size, n_features) float32
    y: np.ndarray          # shape (n_samples,) int64 class indices
    meta: list[dict] = field(default_factory=list)  # [{symbol, dates, ...}]
    drop_nan: int = 0      # windows dropped because of NaN features

    @property
    def n_samples(self) -> int:
        return len(self.meta)

    def astype(self, dtype: np.dtype = np.float32) -> "SplitData":
        return SplitData(X=self.X.astype(dtype), y=self.y.copy(), meta=self.meta, drop_nan=self.drop_nan)


def split_frame_by_ratio(
    df: pd.DataFrame,
    train_ratio: float,
    validation_ratio: float,
    test_ratio: float,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Cut one stock's chronologically-sorted frame with the split ratios.

    The frame is assumed sorted ascending by ``Date`` (produced by ``cleaning``).
    Cut boundaries are fixed offsets (``floor``), so identical input yields
    identical splits every run.
    """
    n = len(df)
    if n == 0:
        return df.iloc[0:0], df.iloc[0:0], df.iloc[0:0]

    n_train = int(round(n * train_ratio))
    n_val = int(round(n * validation_ratio))
    # Remainder to n goes to test so the segments always tile the series.
    n_test = n - n_train - n_val
    if n_test < 0:  # pathological small frame
        n_val = max(0, n_val + n_test)
        n_test = max(0, n - n_train - n_val)

    train = df.iloc[:n_train]
    val = df.iloc[n_train:n_train + n_val]
    test = df.iloc[n_train + n_val:]
    return train, val, test


def build_sequences(
    df: pd.DataFrame,
    symbol: str,
    window_size: int,
    feature_columns: Iterable[str],
    label_column: str = "label",
    drop_nan: bool = True,
    stride: int = 1,
) -> SplitData:
    """Create sliding windows (X, y, metadata) for ONE stock.

    Args:
        df: cleaned, feature-engineered, label-annotated, Date-sorted frame.
        symbol: the stock identity stamped on every window's metadata.  The
            caller MUST pass the true symbol; this is the leakage guard.
        window_size: trailing bars per sample (features of bars
            ``[t-window+1 .. t]``).
        feature_columns: feature column names used as the window channels,
            in this exact order.
        label_column: class-index column; the sample's label is the LAST row's
            value, i.e. the forward label of bar ``t`` (window end).
        drop_nan: if True, windows containing any NaN/±inf feature cell are
            dropped (warm-up windows and gap bars).  If False they are kept —
            models must tolerate NaN, so keep True unless you know otherwise.
        stride: spacing between window starts (0 < stride).

    Returns:
        A :class:`SplitData` with ``X`` float32 of shape
        ``(m, window_size, len(feature_columns))`` and aligned ``y``/``meta``.
        ``meta`` entries contain ``symbol``, ``window_start_date`` and
        ``window_end_date`` so every sample remains attributable.
    """
    features = list(feature_columns)
    if not features:
        raise ValueError("feature_columns cannot be empty")
    if df.empty:
        return SplitData(X=np.empty((0, window_size, len(features)), dtype=np.float32),
                         y=np.empty((0,), dtype=np.int64))
    if window_size < 1:
        raise ValueError("window_size must be >= 1")
    if stride < 1:
        raise ValueError("stride must be >= 1")
    missing = [c for c in [*features, label_column, "Date"] if c not in df.columns]
    if missing:
        raise ValueError(f"sequence input missing columns: {missing}")

    feat = df[features].to_numpy(dtype=np.float64)
    labels = df[label_column].to_numpy(dtype=np.float64)
    dates = df["Date"].to_numpy()

    n = len(df)
    starts = range(0, n - window_size + 1, stride)
    X_list: list[np.ndarray] = []
    y_list: list[np.ndarray] = []
    meta: list[dict] = []
    dropped_nan = 0

    for i in starts:
        end = i + window_size - 1
        label = labels[end]
        if not np.isfinite(label):
            continue  # trailing bars with no forward label -> no truth
        window = feat[i:i + window_size, :]
        if drop_nan and not np.isfinite(window).all():
            dropped_nan += 1
            continue
        X_list.append(window)
        y_list.append(int(label))
        meta.append(
            {
                "symbol": symbol,
                "window_start_date": pd.Timestamp(dates[i]).strftime("%Y-%m-%d"),
                "window_end_date": pd.Timestamp(dates[end]).strftime("%Y-%m-%d"),
            }
        )

    X_array = (
        np.stack(X_list).astype(np.float32)
        if X_list
        else np.empty((0, window_size, len(features)), dtype=np.float32)
    )
    y_array = np.asarray(y_list, dtype=np.int64)
    return SplitData(X=X_array, y=y_array, meta=meta, drop_nan=dropped_nan)


def build_split_sequences(
    frame: pd.DataFrame,
    symbol: str,
    settings: Settings,
    feature_columns: Iterable[str] | None = None,
    drop_nan: bool = True,
    stride: int = 1,
) -> dict[str, SplitData]:
    """Full per-stock prep: chronological split, then windows per fold.

    This is the recommended entry point for the training pipelines.  The split
    happens on rows before windowing, which structurally prevents leakage
    between folds (no window crosses a boundary).

    Args:
        frame: cleaned + features + labels per-stock frame (Date-sorted).
        symbol: stock identity stamped on every window.
        settings: window_size, ratios and feature_columns.

    Returns:
        ``{"train": SplitData, "validation": SplitData, "test": SplitData}``.
    """
    features = list(feature_columns) if feature_columns is not None else list(settings.feature_columns)
    train, val, test = split_frame_by_ratio(
        frame, settings.train_ratio, settings.validation_ratio, settings.test_ratio
    )

    def _build(sub: pd.DataFrame) -> SplitData:
        return build_sequences(
            sub.reset_index(drop=True),
            symbol=symbol,
            window_size=settings.window_size,
            feature_columns=features,
            drop_nan=drop_nan,
            stride=stride,
        )

    return {"train": _build(train), "validation": _build(val), "test": _build(test)}


def combine(split_sets: Iterable[dict[str, SplitData]]) -> dict[str, SplitData]:
    """Join per-stock folds into universe folds.

    Legal ONLY after every stock produced its own windows (see module doc).
    Merging is done fold-by-fold (train with train, …) preserving each sample's
    ``symbol`` in the metadata, so stock identity is never lost.
    """
    merged: dict[str, SplitData] = {}
    for stock_split in split_sets:
        for fold, data in stock_split.items():
            if fold not in merged:
                merged[fold] = data
                continue
            current = merged[fold]
            merged[fold] = SplitData(
                X=np.concatenate([current.X, data.X], axis=0),
                y=np.concatenate([current.y, data.y], axis=0),
                meta=current.meta + data.meta,
                drop_nan=current.drop_nan + data.drop_nan,
            )
    return merged


def dataset_sizes(split_sets: Iterable[dict[str, SplitData]]) -> dict[str, dict[str, int]]:
    """Per-fold sample counts across all stocks (for logging/stats)."""
    summary: dict[str, dict[str, int]] = {
        fold: {"symbols": 0, "samples": 0} for fold in ("train", "validation", "test")
    }
    seen: set[str] = set()
    for stock_split in split_sets:
        for fold, data in stock_split.items():
            summary[fold]["samples"] += data.n_samples
            seen.update({s["symbol"] for s in data.meta})
    for fold in summary:
        summary[fold]["symbols"] = len(seen)
    return summary


# ---------------------------------------------------------------------------
# Serialization (joblib preferred, pickle fallback — no hard sklearn dependency)
# ---------------------------------------------------------------------------

try:  # pragma: no cover - environment dependent
    import joblib as _joblib

    _HAS_JOBLIB = True
except Exception:  # pragma: no cover - environment dependent
    _joblib = None
    _HAS_JOBLIB = False


import pickle  # noqa: E402  (fallback serializer)


def _save_artifact(path: str | Path, obj) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    if _HAS_JOBLIB:
        _joblib.dump(obj, path)
    else:
        with open(path, "wb") as fh:
            pickle.dump(obj, fh)


def _load_artifact(path: str | Path):
    path = Path(path)
    if _HAS_JOBLIB:
        return _joblib.load(path)
    with open(path, "rb") as fh:
        return pickle.load(fh)


# ---------------------------------------------------------------------------
# StandardScaler (fit on train only; sklearn-compatible attributes)
# ---------------------------------------------------------------------------


class StandardScaler:
    """Standardize features using statistics learned from ``fit`` data only.

    ``fit`` must be called on training data; ``transform`` applies the same
    mean/scale to validation, test and inference rows.  Zero-variance features
    are left unscaled (scale -> 1.0) so they are not destroyed and no NaN is
    introduced.  Attributes mirror ``sklearn.preprocessing.StandardScaler``
    (``mean_``, ``scale_``) so the fitted object is joblib/pickle serializable
    and interchangeable with sklearn's.
    """

    def __init__(self) -> None:
        self.mean_: np.ndarray | None = None
        self.scale_: np.ndarray | None = None
        self.n_features_in_: int | None = None

    def fit(self, X: np.ndarray) -> "StandardScaler":
        X = np.asarray(X, dtype=np.float64)
        if X.ndim != 2:
            raise ValueError(f"StandardScaler.fit expects a 2D array, got ndim={X.ndim}")
        self.n_features_in_ = X.shape[1]
        self.mean_ = X.mean(axis=0)
        std = X.std(axis=0)
        self.scale_ = np.where(std == 0.0, 1.0, std)
        return self

    def transform(self, X: np.ndarray) -> np.ndarray:
        if self.mean_ is None or self.scale_ is None:
            raise RuntimeError("scaler has not been fit; call fit on train data first")
        X = np.asarray(X, dtype=np.float64)
        if X.shape[1] != self.n_features_in_:
            raise ValueError(
                f"expected {self.n_features_in_} feature columns, got {X.shape[1]}"
            )
        return (X - self.mean_) / self.scale_

    def fit_transform(self, X: np.ndarray) -> np.ndarray:
        self.fit(X)
        return self.transform(X)

    def get_params(self) -> dict:
        if self.mean_ is None:
            return {}
        return {
            "mean_": self.mean_.tolist(),
            "scale_": self.scale_.tolist(),
            "n_features_in_": self.n_features_in_,
        }


# ---------------------------------------------------------------------------
# Container
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class WindowedDataset:
    """Windowed, leakage-safe train / validation / test dataset.

    Arrays are 3D for ``X`` (samples, timesteps, features) and 1D for ``y``
    (samples,).  The object is frozen so downstream training code cannot
    reorder or mutate the folds accidentally.
    """

    X_train: np.ndarray
    X_val: np.ndarray
    X_test: np.ndarray
    y_train: np.ndarray
    y_val: np.ndarray
    y_test: np.ndarray
    feature_columns: tuple[str, ...]
    scaler: StandardScaler
    scaler_path: str | None
    artifact_path: str | None
    metadata: dict

    @property
    def shapes(self) -> dict[str, tuple[int, ...]]:
        return {
            "train": self.X_train.shape,
            "validation": self.X_val.shape,
            "test": self.X_test.shape,
        }

    @property
    def n_train(self) -> int:
        return int(len(self.y_train))

    @property
    def n_val(self) -> int:
        return int(len(self.y_val))

    @property
    def n_test(self) -> int:
        return int(len(self.y_test))

    @property
    def splits(self) -> tuple[tuple[np.ndarray, np.ndarray], ...]:
        """Ordered ``((X_train, y_train), (X_val, y_val), (X_test, y_test))``."""
        return (
            (self.X_train, self.y_train),
            (self.X_val, self.y_val),
            (self.X_test, self.y_test),
        )


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------

def _resolve_window_settings(settings, window_size, prediction_horizon):
    """Resolve window/horizon from an explicit arg or a Settings-like object.

    Defaults (WINDOW_SIZE=30, horizon=1) apply only when nothing is configured,
    so 20/30/60 are selectable purely through configuration — no source change.
    """
    if window_size is None:
        window_size = int(settings.window_size) if settings is not None else 30  # type: ignore[attr-defined]
    if prediction_horizon is None:
        prediction_horizon = int(settings.prediction_horizon) if settings is not None else 1  # type: ignore[attr-defined]
    up_threshold = float(getattr(settings, "up_threshold", 0.005)) if settings is not None else 0.005
    down_threshold = float(getattr(settings, "down_threshold", 0.005)) if settings is not None else 0.005
    ratios = (
        float(getattr(settings, "train_ratio", 0.70)),
        float(getattr(settings, "validation_ratio", 0.15)),
        float(getattr(settings, "test_ratio", 0.15)),
    ) if settings is not None else (0.70, 0.15, 0.15)
    return int(window_size), int(prediction_horizon), up_threshold, down_threshold, ratios


def _class_distribution(y: np.ndarray) -> dict:
    total = int(len(y))
    classes = {}
    for name in SUPPORTED_CLASSES:
        idx = CLASS_TO_INDEX[name]
        count = int((y == idx).sum())
        classes[name] = {
            "count": count,
            "percentage": round(count / total * 100.0, 6) if total else 0.0,
        }
    nonzero = [c["count"] for c in classes.values() if c["count"] > 0]
    ratio = round(max(nonzero) / min(nonzero), 6) if len(nonzero) >= 2 else None
    ordered = sorted(
        classes.items(), key=lambda kv: (-kv[1]["count"], SUPPORTED_CLASSES.index(kv[0]))
    )
    return {
        "total": total,
        "classes": classes,
        "imbalance": {
            "ratio": ratio,
            "majority_class": ordered[0][0] if ordered else None,
            "minority_class": ordered[-1][0] if ordered else None,
        },
    }


def _date_bounds(frame: pd.DataFrame, date_column: str) -> dict[str, str | None]:
    if len(frame) == 0:
        return {"min": None, "max": None}
    return {
        "min": pd.Timestamp(frame[date_column].min()).strftime("%Y-%m-%d"),
        "max": pd.Timestamp(frame[date_column].max()).strftime("%Y-%m-%d"),
    }


def _print_shapes(windowed: WindowedDataset, label_mapping: dict) -> None:
    m = windowed.metadata
    print("=== Leakage-safe windowed dataset (chronological, no shuffle) ===")
    print(f"window_size={m['window_size']}  prediction_horizon={m['prediction_horizon']}")
    print(f"feature_columns={list(m['feature_columns'])}  target_column={m['target_column']}")
    print(f"scaler fit on: train only  |  scaler saved: {windowed.scaler_path is not None}")
    print(f"artifact saved: {windowed.artifact_path is not None}")
    print()
    for fold in ("train", "validation", "test"):
        dr = m["date_ranges"][fold]
        cd = m["class_distribution"][fold]
        parts = " | ".join(
            f"{name}={cd['classes'][name]['count']} ({cd['classes'][name]['percentage']:.1f}%)"
            for name in SUPPORTED_CLASSES
        )
        print(
            f"{fold:11s} X={m['shapes'][fold]}  y=({cd['total']},)  "
            f"dates={dr['min']}..{dr['max']}  [{parts}]"
        )
    print(
        "imbalance ratio (train/val/test): "
        f"{m['class_distribution']['train']['imbalance']['ratio']} / "
        f"{m['class_distribution']['validation']['imbalance']['ratio']} / "
        f"{m['class_distribution']['test']['imbalance']['ratio']}"
    )
    print("strict date ordering:", m["strict_date_ordering"])
    print("=" * 60)


# ---------------------------------------------------------------------------
# main builder
# ---------------------------------------------------------------------------

PREPROCESSING_VERSION = "1.0.0"
ARTIFACT_SCHEMA_VERSION = "1.0"


def create_sequences(
    df: pd.DataFrame,
    feature_columns: Iterable[str],
    target_column: str = "target",
    date_column: str = "Date",
    symbol: str = "UNKNOWN",
    settings=None,
    window_size: int | None = None,
    prediction_horizon: int | None = None,
    artifact_dir: str | Path | None = None,
    save_artifact: bool = True,
    stride: int = 1,
) -> WindowedDataset:
    """Build a leakage-safe, chronologically-split, windowed dataset.

    For each bar ``t`` (window end), the input window is
    ``X[t-window_size+1 .. t]`` — only causal/past features — and the target is
    the precomputed forward label at ``t`` (produced by
    :mod:`preprocessing.labels`, which encodes ``prediction_horizon`` ahead
    movement).  No future values ever appear inside an input window, and the
    target is never recomputed here (no future leakage).

    Scaling
    -------
    A :class:`StandardScaler` is fit **only on the training fold's feature
    rows**.  Validation, test and inference rows are transformed with those
    train-learned parameters.  The fitted scaler is persisted to disk and the
    same object must be reloaded at inference time — never re-fit.

    Args:
        df: prepared per-stock frame (cleaned + causal features + forward
            target), containing ``date_column``, every ``feature_columns`` entry
            and ``target_column``.
        feature_columns: feature column names, in model-input order.
        target_column: precomputed forward class-index column.
        date_column: date column used for sorting and splitting.
        symbol: stock identity stamped on every window's metadata.
        settings: object exposing ``window_size``, ``prediction_horizon``,
            ``up_threshold``, ``down_threshold`` and split ratios (e.g.
            :class:`config.config.Settings`).
        window_size / prediction_horizon: explicit overrides (configurable;
            20/30/60 supported).  Taken from ``settings`` when not given.
        artifact_dir: directory for the saved scaler + preprocessing artifact.
        save_artifact: whether to persist the scaler + metadata artifact.
        stride: spacing between window starts.

    Returns:
        A frozen :class:`WindowedDataset` with 3D ``X`` arrays, 1D ``y``
        arrays, the fitted :class:`StandardScaler`, and metadata (incl. the
        saved scaler/artifact paths).
    """
    feature_columns = list(feature_columns)
    if not feature_columns:
        raise ValueError("feature_columns cannot be empty")

    window_size, prediction_horizon, up_threshold, down_threshold, ratios = (
        _resolve_window_settings(settings, window_size, prediction_horizon)
    )
    train_ratio, val_ratio, test_ratio = ratios

    required = [*feature_columns, target_column, date_column]
    missing = [c for c in required if c not in df.columns]
    if missing:
        raise ValueError(f"sequence builder missing columns: {missing}")

    # Target must never be a feature.
    if target_column in feature_columns:
        raise ValueError(f"target_column '{target_column}' must not be in feature_columns")
    target_like = {c for c in feature_columns if c.lower() in {"target", "label", "forward_return"}}
    if target_like:
        raise ValueError(f"target-like columns must not be features (target leakage): {sorted(target_like)}")

    if window_size < 1:
        raise ValueError("window_size must be >= 1")
    if prediction_horizon < 1:
        raise ValueError("prediction_horizon must be >= 1")
    total_ratio = train_ratio + val_ratio + test_ratio
    if not abs(total_ratio - 1.0) < 1e-9:
        raise ValueError(f"split ratios must sum to 1, got {total_ratio:.4f}")
    if train_ratio <= 0 or val_ratio <= 0 or test_ratio <= 0:
        raise ValueError("all split ratios must be > 0")

    # Sort by date; strictly increasing dates required for strict separation.
    work = df[[date_column] + feature_columns + [target_column]].copy()
    work[date_column] = pd.to_datetime(work[date_column])
    work = work.sort_values(date_column, kind="mergesort").reset_index(drop=True)
    dates = work[date_column]
    if dates.duplicated().any():
        dup = dates[dates.duplicated()].iloc[0]
        raise ValueError(
            f"duplicate date '{pd.Timestamp(dup).strftime('%Y-%m-%d')}' prevents "
            "strict chronological separation; deduplicate dates first"
        )
    if not dates.is_monotonic_increasing:
        raise ValueError("dates must be sortable to a strictly increasing sequence")

    # Chronological split by position (70/15/15 by default), never shuffled.
    train_df, val_df, test_df = split_frame_by_ratio(
        work, train_ratio, val_ratio, test_ratio
    )

    # Fit scaler on TRAIN features only (finite rows).  Never fit on val/test.
    scaler = StandardScaler()
    X_train_raw = train_df[feature_columns].to_numpy(dtype=np.float64)
    finite_train = np.isfinite(X_train_raw).all(axis=1)
    scaler.fit(X_train_raw[finite_train])

    def _transform_frame(sub: pd.DataFrame) -> pd.DataFrame:
        out = sub.copy()
        out[feature_columns] = scaler.transform(
            out[feature_columns].to_numpy(dtype=np.float64)
        )
        return out

    train_s = _transform_frame(train_df)
    val_s = _transform_frame(val_df)
    test_s = _transform_frame(test_df)

    # Build sequences per fold (windows never cross fold boundaries).
    tr = build_sequences(
        train_s, symbol, window_size, feature_columns,
        label_column=target_column, drop_nan=True, stride=stride,
    )
    va = build_sequences(
        val_s, symbol, window_size, feature_columns,
        label_column=target_column, drop_nan=True, stride=stride,
    )
    te = build_sequences(
        test_s, symbol, window_size, feature_columns,
        label_column=target_column, drop_nan=True, stride=stride,
    )

    X_train = tr.X.astype(np.float32)
    y_train = tr.y.astype(np.int64)
    X_val = va.X.astype(np.float32)
    y_val = va.y.astype(np.int64)
    X_test = te.X.astype(np.float32)
    y_test = te.y.astype(np.int64)

    # Strict date separation (window end dates) after NaN drops.
    def _fold_bounds(data: SplitData) -> dict[str, str | None]:
        ends = [m["window_end_date"] for m in data.meta]
        if not ends:
            return {"min": None, "max": None}
        return {"min": min(ends), "max": max(ends)}

    tr_b = _fold_bounds(tr)
    va_b = _fold_bounds(va)
    te_b = _fold_bounds(te)

    def _earlier(a, b):
        if a is None or b is None:
            return True
        return pd.Timestamp(a) < pd.Timestamp(b)

    strict_order = _earlier(tr_b["max"], va_b["min"]) and _earlier(va_b["max"], te_b["min"])
    if not strict_order:
        raise ValueError(
            f"strict date ordering violated: "
            f"max(train)={tr_b['max']} >= min(val)={va_b['min']} or "
            f"max(val)={va_b['max']} >= min(test)={te_b['min']}"
        )

    # Artifact dir.
    if artifact_dir is None:
        if settings is not None and hasattr(settings, "processed_dir"):
            artifact_dir = Path(settings.processed_dir) / "preprocessing_artifacts"  # type: ignore[attr-defined]
        else:
            artifact_dir = Path("preprocessing_artifacts")
    artifact_dir = Path(artifact_dir)
    artifact_dir.mkdir(parents=True, exist_ok=True)

    # Save fitted scaler.
    scaler_path = None
    if save_artifact:
        scaler_path = str(artifact_dir / f"{symbol}.scaler.joblib")
        _save_artifact(scaler_path, scaler)

    # Preprocessing artifact (metadata + fitted scaler).
    artifact_path = None
    if save_artifact:
        artifact_path = str(artifact_dir / f"{symbol}.preprocessing_artifact.joblib")
        artifact = {
            "schema_version": ARTIFACT_SCHEMA_VERSION,
            "preprocessing_version": PREPROCESSING_VERSION,
            "symbol": symbol,
            "window_size": window_size,
            "prediction_horizon": prediction_horizon,
            "up_threshold": up_threshold,
            "down_threshold": down_threshold,
            "date_column": date_column,
            "target_column": target_column,
            "feature_columns": feature_columns,
            "label_mapping": dict(CLASS_TO_INDEX),
            "index_to_class": dict(INDEX_TO_CLASS),
            "classes": list(SUPPORTED_CLASSES),
            "scaler": scaler,
            "scaler_path": scaler_path,
            "target_is_feature": False,
            "future_return_used_as_feature": False,
            "parameters_note": (
                "window_size, prediction_horizon, up_threshold and down_threshold "
                "are experimental project parameters, not universal financial rules."
            ),
            "shapes": {
                "train": X_train.shape,
                "validation": X_val.shape,
                "test": X_test.shape,
            },
            "n_samples": {
                "train": int(len(y_train)),
                "validation": int(len(y_val)),
                "test": int(len(y_test)),
            },
            "class_distribution": {
                "train": _class_distribution(y_train),
                "validation": _class_distribution(y_val),
                "test": _class_distribution(y_test),
            },
            "date_ranges": {
                "train": tr_b,
                "validation": va_b,
                "test": te_b,
            },
            "strict_date_ordering": strict_order,
            "leakage_guarantees": {
                "target_not_in_features": True,
                "scaler_fit_on_train_only": True,
                "val_test_transformed_with_train_params": True,
                "no_future_values_in_window": True,
                "target_is_forward_label_not_recomputed": True,
                "no_shuffle": True,
                "test_not_used_for_model_selection": True,
            },
        }
        _save_artifact(artifact_path, artifact)

    metadata = {
        "schema_version": ARTIFACT_SCHEMA_VERSION,
        "preprocessing_version": PREPROCESSING_VERSION,
        "builder": "preprocessing.sequences.create_sequences",
        "chronological": True,
        "shuffle": False,
        "symbol": symbol,
        "window_size": window_size,
        "prediction_horizon": prediction_horizon,
        "up_threshold": up_threshold,
        "down_threshold": down_threshold,
        "date_column": date_column,
        "target_column": target_column,
        "feature_columns": feature_columns,
        "label_mapping": dict(CLASS_TO_INDEX),
        "classes": list(SUPPORTED_CLASSES),
        "n_rows_total": int(len(work)),
        "n_samples": {
            "train": int(len(y_train)),
            "validation": int(len(y_val)),
            "test": int(len(y_test)),
        },
        "shapes": {
            "train": X_train.shape,
            "validation": X_val.shape,
            "test": X_test.shape,
        },
        "date_ranges": {
            "train": tr_b,
            "validation": va_b,
            "test": te_b,
        },
        "boundaries": {
            "train_max_date": tr_b["max"],
            "val_min_date": va_b["min"],
            "val_max_date": va_b["max"],
            "test_min_date": te_b["min"],
        },
        "strict_date_ordering": strict_order,
        "class_distribution": {
            "train": _class_distribution(y_train),
            "validation": _class_distribution(y_val),
            "test": _class_distribution(y_test),
        },
        "scaler": scaler.get_params(),
        "scaler_path": scaler_path,
        "artifact_path": artifact_path,
        "scaler_fit_on": "train_only",
        "leakage_guarantees": artifact["leakage_guarantees"] if save_artifact else {
            "target_not_in_features": True,
            "scaler_fit_on_train_only": True,
            "val_test_transformed_with_train_params": True,
            "no_future_values_in_window": True,
            "target_is_forward_label_not_recomputed": True,
            "no_shuffle": True,
            "test_not_used_for_model_selection": True,
        },
    }

    windowed = WindowedDataset(
        X_train=X_train,
        X_val=X_val,
        X_test=X_test,
        y_train=y_train,
        y_val=y_val,
        y_test=y_test,
        feature_columns=tuple(feature_columns),
        scaler=scaler,
        scaler_path=scaler_path,
        artifact_path=artifact_path,
        metadata=metadata,
    )

    _print_shapes(windowed, dict(CLASS_TO_INDEX))
    return windowed


def load_preprocessing_artifact(path: str | Path) -> dict:
    """Load a preprocessing artifact saved by :func:`create_sequences`.

    Returns the artifact dict containing the fitted :class:`StandardScaler`
    under ``artifact["scaler"]`` plus all preprocessing metadata.  Use the
    returned scaler's ``transform`` at inference time — never re-fit it.
    """
    return _load_artifact(path)
