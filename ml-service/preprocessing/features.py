"""Feature engineering: explicit, configurable, causal technical indicators.

Input contract
--------------
A clean chronological OHLCV frame with canonical columns
``Date, Open, High, Low, Close, Volume`` (as produced by
:mod:`preprocessing.cleaning`).  ``Date`` is preserved verbatim.

Output contract
---------------
``build_features(frame, config)`` returns a copy of the frame with the raw
OHLCV block followed by the derived feature block:

    RAW     Open, High, Low, Close, Volume
    RETURN, PRICE_CHANGE,
    SMA_10  SMA_20  SMA_50              (configurable windows)
    EMA_10  EMA_20  EMA_50              (configurable windows)
    RSI_14                              (configurable windows)
    MACD  MACD_SIGNAL  MACD_HIST        (configurable fast/slow/signal)
    MOMENTUM_10                         (configurable period)
    VOLATILITY_10  VOLATILITY_20        (rolling std of returns)
    VOLUME_CHANGE

Leakage rules (load-bearing, see ``test_no_future_data_is_referenced``)
-----------------------------------------------------------------------
* Every feature at bar ``t`` depends only on information available at ``t``
  or earlier: rolling/expanding windows, ``shift``/``diff``-based lags, never
  centered or backfilled windows.
* Statistics never cross stocks; call the builder once per cleaned symbol.
* Rolling indicators naturally produce NaN during the warm-up head.  These
  are **never forward-filled** and never synthesized.  After computation the
  caller may drop the unusable initial rows (``na_policy="drop_leading"``,
  the default) — only head rows, never mid-series NaN.
* No target/label columns are added here; that is the job of
  :mod:`preprocessing.labels`.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, asdict
from pathlib import Path
from typing import Literal

import numpy as np
import pandas as pd

from config.config import CANONICAL_COLUMNS

TRADING_DAYS_PER_YEAR: int = 252


# ---------------------------------------------------------------------------
# config
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class FeaturesConfig:
    """Feature windows/periods and naming policy.  Feature names are derived
    from the windows, so changing ``sma_windows=(12, 21)`` yields
    ``SMA_12`` / ``SMA_21`` columns automatically."""

    sma_windows: tuple[int, ...] = (10, 20, 50)
    ema_windows: tuple[int, ...] = (10, 20, 50)
    rsi_windows: tuple[int, ...] = (14,)
    macd_fast: int = 12
    macd_slow: int = 26
    macd_signal: int = 9
    momentum_period: int = 10
    volatility_windows: tuple[int, ...] = (10, 20)
    annualize_volatility: bool = False
    add_raw_ohlcv: bool = True
    # "keep" preserves every row (warm-up NaNs stay); "drop_leading" removes
    # the unusable initial rows AFTER all features are computed.
    na_policy: Literal["keep", "drop_leading"] = "drop_leading"

    def __post_init__(self) -> None:
        for name, windows in (
            ("sma_windows", self.sma_windows),
            ("ema_windows", self.ema_windows),
            ("rsi_windows", self.rsi_windows),
            ("volatility_windows", self.volatility_windows),
        ):
            if not windows or any(not isinstance(w, int) or w <= 0 for w in windows):
                raise ValueError(f"{name} must be a non-empty tuple of positive ints")
        for name, value in (
            ("macd_fast", self.macd_fast),
            ("macd_slow", self.macd_slow),
            ("macd_signal", self.macd_signal),
            ("momentum_period", self.momentum_period),
        ):
            if not isinstance(value, int) or value <= 0:
                raise ValueError(f"{name} must be a positive int")
        if self.macd_fast >= self.macd_slow:
            raise ValueError("macd_fast must be < macd_slow")

    @property
    def feature_names(self) -> tuple[str, ...]:
        """Explicit derived-feature column names for this configuration."""
        names: list[str] = ["RETURN", "PRICE_CHANGE"]
        names += [f"SMA_{w}" for w in self.sma_windows]
        names += [f"EMA_{w}" for w in self.ema_windows]
        names += [f"RSI_{w}" for w in self.rsi_windows]
        names += ["MACD", "MACD_SIGNAL", "MACD_HIST"]
        names.append(f"MOMENTUM_{self.momentum_period}")
        names += [f"VOLATILITY_{w}" for w in self.volatility_windows]
        names.append("VOLUME_CHANGE")
        return tuple(names)


DEFAULT_FEATURES_CONFIG: FeaturesConfig = FeaturesConfig()


# ---------------------------------------------------------------------------
# individual indicators (single series, causal, NaN-preserving)
# ---------------------------------------------------------------------------

def returns_1d(close: pd.Series) -> pd.Series:
    """(Close_t - Close_{t-1}) / Close_{t-1}; NaN on the first bar."""
    return close.pct_change(1, fill_method=None).replace([np.inf, -np.inf], np.nan)


def price_change_1d(close: pd.Series) -> pd.Series:
    """Close_t - Close_{t-1}; NaN on the first bar."""
    return close.diff(1)


def sma(close: pd.Series, period: int) -> pd.Series:
    """Rolling mean of ``period`` trailing closes incl. the current bar."""
    if period <= 0:
        raise ValueError("period must be a positive int")
    return close.rolling(window=period, min_periods=period).mean()


def ema(close: pd.Series, span: int) -> pd.Series:
    """EWMA (``span=*span*``, ``adjust=False``).  NaN until ``span`` rows."""
    if span <= 0:
        raise ValueError("span must be a positive int")
    return close.ewm(span=span, adjust=False, min_periods=span).mean()


def rsi(close: pd.Series, period: int = 14) -> pd.Series:
    """Wilder's RSI in [0, 100].

    Seed gain/loss averages with ``ewm(alpha=1/period, adjust=False)``,
    matching mainstream TA libraries while never looking ahead.
    """
    if period <= 0:
        raise ValueError("period must be a positive int")
    delta = close.diff()
    gain = delta.clip(lower=0.0)
    loss = -delta.clip(upper=0.0)
    avg_gain = gain.ewm(alpha=1.0 / period, adjust=False, min_periods=period).mean()
    avg_loss = loss.ewm(alpha=1.0 / period, adjust=False, min_periods=period).mean()
    loss_nonzero = avg_loss.ne(0.0)
    rs = avg_gain / avg_loss.where(loss_nonzero)
    value = 100.0 - 100.0 / (1.0 + rs)
    # Pure uptrend: no losses -> RS=inf -> RSI=100.  Flat head/warm-up -> NaN.
    value = value.where(loss_nonzero, np.where(avg_gain > 0, 100.0, np.nan))
    return value


def macd(
    close: pd.Series,
    fast: int = 12,
    slow: int = 26,
    signal_period: int = 9,
) -> pd.DataFrame:
    """MACD line, signal (EMA of the line) and histogram.  All causal."""
    line = ema(close, fast) - ema(close, slow)
    signal = line.ewm(span=signal_period, adjust=False, min_periods=signal_period).mean()
    hist = line - signal
    return pd.DataFrame(
        {"MACD": line, "MACD_SIGNAL": signal, "MACD_HIST": hist},
        index=close.index,
    )


def momentum(close: pd.Series, period: int = 10) -> pd.Series:
    """Price momentum ``Close_t - Close_{t-period}``; NaN during warm-up."""
    if period <= 0:
        raise ValueError("period must be a positive int")
    return close.diff(period)


def volatility(returns: pd.Series, period: int = 20, annualize: bool = False) -> pd.Series:
    """Rolling std dev of ``period`` trailing daily returns."""
    if period <= 0:
        raise ValueError("period must be a positive int")
    std = returns.rolling(window=period, min_periods=period).std()
    if annualize:
        std = std * np.sqrt(TRADING_DAYS_PER_YEAR)
    return std


def volume_change(volume: pd.Series) -> pd.Series:
    """(Volume_t - Volume_{t-1}) / Volume_{t-1}; NaN on the first bar."""
    return volume.pct_change(1, fill_method=None).replace([np.inf, -np.inf], np.nan)


# ---------------------------------------------------------------------------
# metadata / report
# ---------------------------------------------------------------------------

@dataclass(frozen=True)
class FeatureSpec:
    """Machine- and human-readable description of one derived feature."""

    name: str
    family: str          # RETURN | PRICE | SMA | EMA | RSI | MACD | MOMENTUM | VOLATILITY | VOLUME
    category: str        # RAW | TREND | OSCILLATOR | MOMENTUM | VOLATILITY | RETURN | VOLUME
    kind: Literal["RAW", "DERIVED"]
    definition: str
    window: int | None
    source_columns: tuple[str, ...]
    causal: bool = True

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass(frozen=True)
class FeatureCatalog:
    """Full metadata report for a feature configuration."""

    schema_version: str
    config: dict
    raw_columns: tuple[str, ...]
    features: tuple[FeatureSpec, ...]
    derived_names: tuple[str, ...]
    first_valid_index: dict[str, int] | None = None
    warmup_rows: int | None = None

    def to_dict(self) -> dict:
        return {
            "schema_version": self.schema_version,
            "config": self.config,
            "raw_columns": list(self.raw_columns),
            "features": [f.to_dict() for f in self.features],
            "derived_names": list(self.derived_names),
            "first_valid_index": self.first_valid_index,
            "warmup_rows": self.warmup_rows,
        }


FEATURE_SCHEMA_VERSION = "1.0"

_RAW_CATEGORY = "RAW"
_DEFINITIONS: dict[str, tuple[str, str, tuple[str, ...]]] = {
    # name: (family, category, source_columns)
    "RETURN": ("RETURN", "RETURN", ("Close",)),
    "PRICE_CHANGE": ("PRICE", "PRICE", ("Close",)),
    "SMA": ("SMA", "TREND", ("Close",)),
    "EMA": ("EMA", "TREND", ("Close",)),
    "RSI": ("RSI", "OSCILLATOR", ("Close",)),
    "MACD": ("MACD", "OSCILLATOR", ("Close",)),
    "MACD_SIGNAL": ("MACD", "OSCILLATOR", ("Close",)),
    "MACD_HIST": ("MACD", "OSCILLATOR", ("Close",)),
    "MOMENTUM": ("MOMENTUM", "MOMENTUM", ("Close",)),
    "VOLATILITY": ("VOLATILITY", "VOLATILITY", ("RETURN",)),
    "VOLUME_CHANGE": ("VOLUME", "VOLUME", ("Volume",)),
}

_RAW_SPECS = tuple(
    FeatureSpec(
        name=col, family=col, category=_RAW_CATEGORY, kind="RAW",
        definition=f"raw OHLCV channel '{col}'", window=None,
        source_columns=(col,) if col != "Close" else ("Close",),
    )
    for col in ("Open", "High", "Low", "Close", "Volume")
)


def feature_catalog(config: FeaturesConfig | None = None) -> FeatureCatalog:
    """Describe every column ``build_features`` would emit for ``config``."""
    cfg = FeaturesConfig() if config is None else config
    specs: list[FeatureSpec] = [
        FeatureSpec(
            name="RETURN", family="RETURN", category="RETURN", kind="DERIVED",
            definition="(Close_t - Close_t-1) / Close_t-1",
            window=1, source_columns=("Close",),
        ),
        FeatureSpec(
            name="PRICE_CHANGE", family="PRICE", category="PRICE", kind="DERIVED",
            definition="Close_t - Close_t-1",
            window=1, source_columns=("Close",),
        ),
    ]
    for w in cfg.sma_windows:
        specs.append(FeatureSpec(
            name=f"SMA_{w}", family=_DEFINITIONS["SMA"][0], category=_DEFINITIONS["SMA"][1],
            kind="DERIVED", definition=f"rolling mean of Close over {w} sessions",
            window=w, source_columns=_DEFINITIONS["SMA"][2],
        ))
    for w in cfg.ema_windows:
        specs.append(FeatureSpec(
            name=f"EMA_{w}", family=_DEFINITIONS["EMA"][0], category=_DEFINITIONS["EMA"][1],
            kind="DERIVED", definition=f"EWMA of Close (span={w}, adjust=False)",
            window=w, source_columns=_DEFINITIONS["EMA"][2],
        ))
    for w in cfg.rsi_windows:
        specs.append(FeatureSpec(
            name=f"RSI_{w}", family=_DEFINITIONS["RSI"][0], category=_DEFINITIONS["RSI"][1],
            kind="DERIVED", definition=f"Wilder RSI over {w} sessions (100 - 100/(1+RS))",
            window=w, source_columns=_DEFINITIONS["RSI"][2],
        ))
    specs.append(FeatureSpec(
        name="MACD", family=_DEFINITIONS["MACD"][0], category=_DEFINITIONS["MACD"][1],
        kind="DERIVED",
        definition=f"EMA_{cfg.macd_fast} - EMA_{cfg.macd_slow}",
        window=cfg.macd_slow, source_columns=_DEFINITIONS["MACD"][2],
    ))
    specs.append(FeatureSpec(
        name="MACD_SIGNAL", family=_DEFINITIONS["MACD_SIGNAL"][0],
        category=_DEFINITIONS["MACD_SIGNAL"][1], kind="DERIVED",
        definition=f"EMA of MACD over {cfg.macd_signal} sessions",
        window=cfg.macd_signal, source_columns=_DEFINITIONS["MACD_SIGNAL"][2],
    ))
    specs.append(FeatureSpec(
        name="MACD_HIST", family=_DEFINITIONS["MACD_HIST"][0],
        category=_DEFINITIONS["MACD_HIST"][1], kind="DERIVED",
        definition="MACD - MACD_SIGNAL",
        window=cfg.macd_signal, source_columns=_DEFINITIONS["MACD_HIST"][2],
    ))
    specs.append(FeatureSpec(
        name=f"MOMENTUM_{cfg.momentum_period}", family=_DEFINITIONS["MOMENTUM"][0],
        category=_DEFINITIONS["MOMENTUM"][1], kind="DERIVED",
        definition=f"Close_t - Close_t-{cfg.momentum_period}",
        window=cfg.momentum_period, source_columns=_DEFINITIONS["MOMENTUM"][2],
    ))
    for w in cfg.volatility_windows:
        annualized = " (annualized)" if cfg.annualize_volatility else ""
        specs.append(FeatureSpec(
            name=f"VOLATILITY_{w}", family=_DEFINITIONS["VOLATILITY"][0],
            category=_DEFINITIONS["VOLATILITY"][1], kind="DERIVED",
            definition=f"rolling std dev of RETURN over {w} sessions{annualized}",
            window=w, source_columns=_DEFINITIONS["VOLATILITY"][2],
        ))
    specs.append(FeatureSpec(
        name="VOLUME_CHANGE", family=_DEFINITIONS["VOLUME_CHANGE"][0],
        category=_DEFINITIONS["VOLUME_CHANGE"][1], kind="DERIVED",
        definition="(Volume_t - Volume_t-1) / Volume_t-1",
        window=1, source_columns=_DEFINITIONS["VOLUME_CHANGE"][2],
    ))
    raw_columns = tuple(s.name for s in _RAW_SPECS)
    return FeatureCatalog(
        schema_version=FEATURE_SCHEMA_VERSION,
        config=asdict(cfg),
        raw_columns=raw_columns,
        features=(*_RAW_SPECS, *tuple(specs)),
        derived_names=tuple(s.name for s in specs),
    )


def feature_metadata_report(config: FeaturesConfig | None = None) -> dict:
    """Portable JSON-able feature metadata (windows, formulas, sources, policy)."""
    return feature_catalog(config).to_dict()


def write_feature_report(path: str | Path, config: FeaturesConfig | None = None) -> None:
    """Persist the metadata report as JSON (deterministic, no timestamps)."""
    Path(str(path)).write_text(
        json.dumps(feature_metadata_report(config), indent=2), encoding="utf-8"
    )


# ---------------------------------------------------------------------------
# builder
# ---------------------------------------------------------------------------

def _derive(frame: pd.DataFrame, cfg: FeaturesConfig) -> tuple[pd.DataFrame, dict[str, int]]:
    close = frame["Close"].astype(float)
    volume = frame["Volume"].astype(float)
    rets = returns_1d(close)

    data: dict[str, pd.Series] = {"RETURN": rets, "PRICE_CHANGE": price_change_1d(close)}
    for w in cfg.sma_windows:
        data[f"SMA_{w}"] = sma(close, w)
    for w in cfg.ema_windows:
        data[f"EMA_{w}"] = ema(close, w)
    for w in cfg.rsi_windows:
        data[f"RSI_{w}"] = rsi(close, w)
    macd_frame = macd(close, cfg.macd_fast, cfg.macd_slow, cfg.macd_signal)
    for col in ("MACD", "MACD_SIGNAL", "MACD_HIST"):
        data[col] = macd_frame[col]
    data[f"MOMENTUM_{cfg.momentum_period}"] = momentum(close, cfg.momentum_period)
    for w in cfg.volatility_windows:
        data[f"VOLATILITY_{w}"] = volatility(rets, w, annualize=cfg.annualize_volatility)
    data["VOLUME_CHANGE"] = volume_change(volume)

    derived = pd.DataFrame(data, index=frame.index)
    first_valid = {}
    for col in derived.columns:
        notna = derived[col].notna().to_numpy()
        first_valid[col] = int(np.argmax(notna)) if notna.any() else len(derived)
    return derived, first_valid


def build_features(
    frame: pd.DataFrame,
    config: FeaturesConfig | None = None,
) -> pd.DataFrame:
    """Append the configured explicit feature columns to a clean OHLCV frame.

    Args:
        frame: cleaned per-stock frame with canonical ``Date, Open, High, Low,
            Close, Volume`` columns.
        config: feature windows/periods and NaN policy.  ``None`` or any
            non-``FeaturesConfig`` object (e.g. a ``Settings``) uses the
            module defaults (SMA 10/20/50, EMA 10/20/50, RSI 14, MACD 12/26/9,
            MOMENTUM 10, VOLATILITY 10/20).  The default ``na_policy`` drops
            the unusable initial rows *after* computation; nothing is
            forward-filled.

    Returns:
        A copy of ``frame`` with ``Date`` preserved plus the raw OHLCV block
        and the derived feature block.  ``result.attrs["feature_metadata"]``
        carries the metadata report computed for the actual output.

    Raises:
        ValueError: if canonical columns or ``Date`` are missing.
    """
    if "Date" not in frame.columns:
        raise ValueError("cannot build features: missing 'Date' column")
    missing = [c for c in CANONICAL_COLUMNS if c not in frame.columns]
    if missing:
        raise ValueError(f"cannot build features: missing columns {missing}")

    cfg = config if isinstance(config, FeaturesConfig) else FeaturesConfig()
    derived, first_valid = _derive(frame, cfg)

    # Output order: Date, RAW OHLCV block, then the derived feature block.
    parts: list[pd.DataFrame] = [derived]
    if cfg.add_raw_ohlcv:
        parts.insert(0, frame[list(CANONICAL_COLUMNS[1:])].copy())
    out = pd.concat([frame[["Date"]], *parts], axis=1)

    # Never forward-fill indicator NaNs.  Only the unusable *head* rows may be
    # dropped, and only after every feature finished computing.
    warmup_rows = max(first_valid.values()) if first_valid else 0
    if cfg.na_policy == "drop_leading" and warmup_rows > 0:
        out = out.iloc[warmup_rows:].copy()

    report = feature_catalog(cfg).to_dict()
    report["first_valid_index"] = first_valid
    report["warmup_rows"] = warmup_rows
    out.attrs["feature_metadata"] = report
    return out