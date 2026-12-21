"""Central configuration for the ML service.

Every important assumption used by the data pipeline lives here so that a run
is reproducible from a single, inspectable source.  Nothing downstream should
embed magic constants: read them from :func:`get_settings`.

Sections
--------
* Acquisition  - universe, date range, price mode, retries, raw storage.
* Splits       - chronological train/validation/test policy (ratios or dates).
* Windows      - WINDOW_SIZE and PREDICTION_HORIZON for sequence building.
* Targets      - UP / DOWN / SIDEWAYS thresholds.
* Training     - BATCH_SIZE, EPOCHS, LEARNING_RATE, RANDOM_SEED, classifier weights.
* Serving      - MODEL_WEIGHTS paths, RISK_THRESHOLDS, risk logics.
* Identity     - dataset version, source tag.

Environment variable overrides (all optional):

``ML_DATA_START_DATE``      ISO date, e.g. ``2014-01-01``
``ML_DATA_END_DATE``        ISO date; empty/absent means "as recent as possible"
``ML_PRICE_MODE``           ``adjusted`` | ``unadjusted``
``ML_MIN_REQUIRED_ROWS``    integer
``ML_MAX_RETRIES``          integer
``ML_RETRY_DELAY``          float seconds (base for exponential backoff)
``ML_STRICT_MIN_HISTORY``   ``1``/``true`` -> stocks below the threshold are FAILED
``ML_LOG_LEVEL``            ``DEBUG`` | ``INFO`` | ``WARNING`` | ``ERROR``
``ML_WINDOW_SIZE``          trading days per sample window (alias ML_SEQUENCE_LENGTH)
``ML_PREDICTION_HORIZON``   trading days ahead for the target label
``ML_UP_THRESHOLD``         fractional move that defines UP (e.g. 0.005)
``ML_DOWN_THRESHOLD``       fractional move that defines DOWN (e.g. 0.005)
``ML_TRAIN_RATIO``          float (0..1) of each stock's history for training
``ML_VALIDATION_RATIO``     float used after training segment
``ML_TEST_RATIO``           float used last
``ML_BATCH_SIZE``           integer
``ML_EPOCHS``               integer
``ML_LEARNING_RATE``        float
``ML_TRAIN_STRIDE``         spacing between training windows (default 5)
``ML_RANDOM_SEED``          integer used to reseed every stochastic component

Price mode semantics
--------------------
* ``adjusted``   - the provider returns split- AND dividend-adjusted prices and
  the adjustment is applied consistently to Open/High/Low/Close.  This keeps
  the OHLC invariants intact while making decade-long price histories
  comparable (a ₹100 close in 2015 is on the same scale as one in 2025).
  Recommended for technical-indicator based modelling.
* ``unadjusted`` - raw exchange prices exactly as traded.  Corporate actions
  create discontinuities (gaps) in the historical series, but the prices are
  the "true" traded prices.  ``Adj Close`` is dropped, never mixed into OHLC.

The mode is recorded in the dataset metadata so that every later model result
can be traced back to the exact price treatment used.

Split policy
------------
Splits are **chronological and per-stock**: each stock's history is cut at the
same fraction of its own length (train -> validation -> test), never randomly
shuffled across the whole universe.  All scaler statistics must be computed
from training rows only.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path

# --------------------------------------------------------------------------
# Paths
# --------------------------------------------------------------------------
# Project root = parent of this ``config`` package (…/ml-service).
PROJECT_ROOT: Path = Path(__file__).resolve().parent.parent

# --------------------------------------------------------------------------
# Dataset versioning
# --------------------------------------------------------------------------
# Bump the minor/major version whenever the acquisition rules change in a way
# that could alter the resulting dataset (date range, price mode, universe…).
DATASET_VERSION: str = "v1.0"

# Canonical raw schema.  Every stored CSV uses exactly these column names.
CANONICAL_COLUMNS: tuple[str, ...] = ("Date", "Open", "High", "Low", "Close", "Volume")

PRICE_MODES: tuple[str, ...] = ("adjusted", "unadjusted")

# The three-class target this project models.  Maps class -> probability index
# in every probability vector the models / ensemble / API produce.
SUPPORTED_CLASSES: tuple[str, str, str] = ("UP", "DOWN", "SIDEWAYS")

# Ambiguous risk levels used by the risk engine, exposing the branch later.
RISK_LEVELS: tuple[str, str, str] = ("LOW", "MEDIUM", "HIGH")


def _env_str(name: str, default: str) -> str:
    value = os.environ.get(name, "").strip()
    return value if value else default


def _env_int(name: str, default: int) -> int:
    value = os.environ.get(name, "").strip()
    if not value:
        return default
    try:
        return int(value)
    except ValueError as exc:  # pragma: no cover - misconfiguration
        raise ValueError(f"Environment variable {name}={value!r} is not an integer") from exc


def _env_float(name: str, default: float) -> float:
    value = os.environ.get(name, "").strip()
    if not value:
        return default
    try:
        return float(value)
    except ValueError as exc:  # pragma: no cover - misconfiguration
        raise ValueError(f"Environment variable {name}={value!r} is not a float") from exc


def _env_bool(name: str, default: bool) -> bool:
    value = os.environ.get(name, "").strip().lower()
    if not value:
        return default
    return value in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class RiskThresholds:
    """Deterministic cut-offs used by the risk engine.

    All probabilities in [0, 1]; volatility fractions are annualized standard
    deviations of daily returns (e.g. 0.30 == 30% annualized volatility).
    """

    down_prob_high: float = 0.60   # P(DOWN) above this -> HIGH risk
    down_prob_low: float = 0.30    # P(DOWN) at or below this contributes to LOW
    up_prob_high: float = 0.65     # P(UP) at or above this can downgrade risk
    volatility_high: float = 0.40  # annualized vol above this -> HIGH risk
    volatility_low: float = 0.20   # annualized vol at or below this favours LOW


@dataclass(frozen=True)
class Settings:
    """Immutable bundle of every setting the ML service depends on."""

    # --- time range (acquisition) -----------------------------------------
    data_start_date: str = "2014-01-01"
    data_end_date: str = ""  # empty -> provider default (most recent close)

    # --- price treatment ----------------------------------------------------
    price_mode: str = "adjusted"

    # --- quality gates ------------------------------------------------------
    min_required_rows: int = 1000
    strict_min_history: bool = False  # True -> below-threshold stocks FAILED

    # --- download resilience ------------------------------------------------
    max_retries: int = 3
    retry_delay: float = 2.0  # seconds; exponential backoff base
    request_timeout: float = 30.0

    # --- sequence windows / labels ------------------------------------------
    # WINDOW_SIZE: trading days per input sample.  30 is the project default;
    # 20 and 60 are common alternatives.  Config only, used by preprocessing.
    window_size: int = 30
    # PREDICTION_HORIZON: trading days ahead the target labels the movement of.
    prediction_horizon: int = 5

    # --- target thresholds ---------------------------------------------------
    # UP if forward_return >= up_threshold; DOWN if <= -down_threshold;
    # otherwise SIDEWAYS.  Specified as fractions (0.005 == 0.5%).
    up_threshold: float = 0.005
    down_threshold: float = 0.005

    # --- chronological split (ratios) ----------------------------------------
    # Applied per-stock along time: first TRAIN_RATIO rows train, next
    # VALIDATION_RATIO validation, last TEST_RATIO test.  Sum must equal 1.
    train_ratio: float = 0.70
    validation_ratio: float = 0.15
    test_ratio: float = 0.15

    # --- training hyper-parameters -------------------------------------------
    batch_size: int = 128
    epochs: int = 60
    learning_rate: float = 1e-3
    # Stride between sliding windows during training.  Inference always uses a
    # single freshest window; a wider training stride keeps the full-universe
    # dataset tractable without changing the chronological split policy.
    train_stride: int = 5
    # Deterministic reseeding: every stochastic component (PyTorch, NumPy,
    # Python hash) must be seeded from this value before work begins.
    random_seed: int = 42

    # --- classifier / ensemble weights ---------------------------------------
    # Per-model weight used by the probability ensemble.  Must sum to ~1.0.
    model_weights: dict[str, float] = field(
        default_factory=lambda: {"cnn": 1 / 3, "cnn_lstm": 1 / 3, "cnn_gru": 1 / 3}
    )

    # --- serving / risk ------------------------------------------------------
    risk_thresholds: RiskThresholds = field(default_factory=RiskThresholds)

    # --- feature contract ----------------------------------------------------
    # The feature set consumed by models in this order (from
    # preprocessing.features.build_features).  Sequence windows are shaped
    # (batch, WINDOW_SIZE, len(FEATURE_COLUMNS)).
    feature_columns: tuple[str, ...] = (
        "RETURN",
        "PRICE_CHANGE",
        "SMA_10",
        "SMA_20",
        "SMA_50",
        "EMA_10",
        "EMA_20",
        "EMA_50",
        "RSI_14",
        "MACD",
        "MACD_SIGNAL",
        "MACD_HIST",
        "MOMENTUM_10",
        "VOLATILITY_10",
        "VOLATILITY_20",
        "VOLUME_CHANGE",
    )

    # --- directories ---------------------------------------------------------
    universe_path: Path = field(default_factory=lambda: PROJECT_ROOT / "data" / "stock_universe.csv")
    raw_dir: Path = field(default_factory=lambda: PROJECT_ROOT / "data" / "raw")
    processed_dir: Path = field(default_factory=lambda: PROJECT_ROOT / "data" / "processed")
    report_dir: Path = field(default_factory=lambda: PROJECT_ROOT / "data" / "reports")
    saved_models_dir: Path = field(default_factory=lambda: PROJECT_ROOT / "saved_models")

    # --- logging -------------------------------------------------------------
    log_level: str = "INFO"

    # --- identity ------------------------------------------------------------
    dataset_version: str = DATASET_VERSION
    data_source: str = "yfinance"

    # ------------------------------------------------------------------
    @property
    def date_range_label(self) -> str:
        end = self.data_end_date or "latest"
        return f"{self.data_start_date}..{end}"

    @property
    def price_mode_is_adjusted(self) -> bool:
        return self.price_mode == "adjusted"

    @property
    def sequence_length(self) -> int:
        """Backward-compatible alias for ``window_size`` (older docs/scripts)."""
        return self.window_size

    @property
    def class_names(self) -> tuple[str, str, str]:
        return SUPPORTED_CLASSES

    @property
    def class_weight_paths(self) -> dict[str, Path]:
        """Default per-model weight locations under ``saved_models``."""
        return {
            name: self.saved_models_dir / f"{name}.weights.h5"
            for name in sorted(self.model_weights)
        }

    @staticmethod
    def _trading_days_to_calendar(trading_days: int) -> int:
        """Approximate calendar-days span for a trading-day count (252/yr)."""
        return int(round(trading_days * 365.25 / 252))

    def _estimated_split_boundary(self, fraction: float) -> str:
        """Estimate where a % of the trading window ends (metadata only).

        Exact boundaries are computed from the acquired series at runtime
        (:mod:`preprocessing.sequences`).  This is a documentation helper for
        ``dataset_metadata.json`` — it assumes a nominal 252 trading days/year
        and, when no end date is configured, a trailing 5-year window.
        """
        start = datetime.strptime(self.data_start_date, "%Y-%m-%d").date()
        if self.data_end_date:
            end = datetime.strptime(self.data_end_date, "%Y-%m-%d").date()
        else:
            end = datetime.now(timezone.utc).date() - timedelta(days=1)
        est_trading_span = round((end - start).days * 252 / 365.25)
        boundary = start + timedelta(days=self._trading_days_to_calendar(round(est_trading_span * fraction)))
        return boundary.isoformat()

    @property
    def train_end_date(self) -> str:
        return self._estimated_split_boundary(self.train_ratio)

    @property
    def validation_end_date(self) -> str:
        return self._estimated_split_boundary(self.train_ratio + self.validation_ratio)

    @property
    def test_end_date(self) -> str:
        return self._estimated_split_boundary(self.train_ratio + self.validation_ratio + self.test_ratio)

    def weight_path(self, model_name: str) -> Path:
        """Resolve where a model's weights are stored/loaded from."""
        return self.class_weight_paths[model_name]

    def split_sum(self) -> float:
        return self.train_ratio + self.validation_ratio + self.test_ratio

    def validate(self) -> None:
        """Raise ``ValueError`` on obviously broken configuration."""
        if self.price_mode not in PRICE_MODES:
            raise ValueError(f"price_mode must be one of {PRICE_MODES}, got {self.price_mode!r}")
        if self.min_required_rows < 1:
            raise ValueError("min_required_rows must be >= 1")
        if self.max_retries < 0:
            raise ValueError("max_retries must be >= 0")
        if self.retry_delay < 0:
            raise ValueError("retry_delay must be >= 0")
        if self.data_end_date and self.data_end_date <= self.data_start_date:
            raise ValueError(
                f"data_end_date ({self.data_end_date}) must be after "
                f"data_start_date ({self.data_start_date})"
            )
        if self.window_size < 2:
            raise ValueError("window_size must be >= 2")
        if self.prediction_horizon < 1:
            raise ValueError("prediction_horizon must be >= 1")
        if self.up_threshold <= 0 or self.down_threshold <= 0:
            raise ValueError("up_threshold and down_threshold must be > 0")
        if not abs(self.split_sum() - 1.0) < 1e-9:
            raise ValueError(
                f"split ratios must sum to 1, got {self.split_sum():.4f}"
            )
        if self.validation_ratio <= 0 or self.test_ratio <= 0 or self.train_ratio <= 0:
            raise ValueError("all split ratios must be > 0")
        if self.batch_size < 1:
            raise ValueError("batch_size must be >= 1")
        if self.epochs < 1:
            raise ValueError("epochs must be >= 1")
        if self.learning_rate <= 0:
            raise ValueError("learning_rate must be > 0")
        weights = self.model_weights
        if not set(weights).issubset({"cnn", "cnn_lstm", "cnn_gru"}):
            raise ValueError(f"unknown model weights keys {set(weights)}")
        if not abs(sum(weights.values()) - 1.0) < 1e-9:
            raise ValueError(f"model_weights must sum to 1, got {sum(weights.values())}")
        if any(w < 0 for w in weights.values()):
            raise ValueError("model_weights must be non-negative")
        rt = self.risk_thresholds
        if any(rt.down_prob_low > rt.down_prob_high for _ in [0]):
            raise ValueError("down_prob_low must be <= down_prob_high")
        if rt.volatility_low > rt.volatility_high:
            raise ValueError("volatility_low must be <= volatility_high")


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Build :class:`Settings` from defaults plus environment overrides."""
    model_weights_default = {"cnn": 1 / 3, "cnn_lstm": 1 / 3, "cnn_gru": 1 / 3}
    settings = Settings(
        data_start_date=_env_str("ML_DATA_START_DATE", "2014-01-01"),
        data_end_date=_env_str("ML_DATA_END_DATE", ""),
        price_mode=_env_str("ML_PRICE_MODE", "adjusted").lower(),
        min_required_rows=_env_int("ML_MIN_REQUIRED_ROWS", 1000),
        strict_min_history=_env_bool("ML_STRICT_MIN_HISTORY", False),
        max_retries=_env_int("ML_MAX_RETRIES", 3),
        retry_delay=_env_float("ML_RETRY_DELAY", 2.0),
        request_timeout=_env_float("ML_REQUEST_TIMEOUT", 30.0),
        window_size=_env_int("ML_WINDOW_SIZE", _env_int("ML_SEQUENCE_LENGTH", 30)),
        prediction_horizon=_env_int("ML_PREDICTION_HORIZON", 5),
        up_threshold=_env_float("ML_UP_THRESHOLD", 0.005),
        down_threshold=_env_float("ML_DOWN_THRESHOLD", 0.005),
        train_ratio=_env_float("ML_TRAIN_RATIO", 0.70),
        validation_ratio=_env_float("ML_VALIDATION_RATIO", 0.15),
        test_ratio=_env_float("ML_TEST_RATIO", 0.15),
        batch_size=_env_int("ML_BATCH_SIZE", 128),
        epochs=_env_int("ML_EPOCHS", 60),
        learning_rate=_env_float("ML_LEARNING_RATE", 1e-3),
        train_stride=_env_int("ML_TRAIN_STRIDE", 5),
        random_seed=_env_int("ML_RANDOM_SEED", 42),
        model_weights=model_weights_default,
        log_level=_env_str("ML_LOG_LEVEL", "INFO").upper(),
    )
    settings.validate()
    return settings


def ensure_directories(settings: Settings | None = None) -> None:
    """Create the data/saved-model directories the pipeline writes into."""
    cfg = settings or get_settings()
    for path in (cfg.raw_dir, cfg.processed_dir, cfg.report_dir, cfg.saved_models_dir):
        path.mkdir(parents=True, exist_ok=True)