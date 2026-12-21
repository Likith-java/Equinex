"""Raw-data validation for the acquisition layer.

Design rules (see data/README.md):

* Nothing suspicious is silently deleted — violations are *counted* and
  surfaced in the quality report so a human decides what to do.
* The only deterministic mutation applied here is duplicate-date resolution:
  keep the **last** occurrence of a repeated trading date (downloads can emit
  the same session twice; the later row wins) and sort ascending by date.
  Every resolution is counted in ``duplicate_rows``.
* OHLCV values are never forward-filled.  Raw market data stays as close to
  the source as possible; gap treatment belongs to the cleaning/feature stage.

Thresholds (``MIN_REQUIRED_ROWS`` etc.) come from :mod:`config.config` — never
hardcode them here.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import pandas as pd

from config.config import CANONICAL_COLUMNS, Settings

PRICE_COLUMNS: tuple[str, ...] = ("Open", "High", "Low", "Close")
REQUIRED_COLUMNS: tuple[str, ...] = CANONICAL_COLUMNS

# Floating-point slack for OHLC comparisons (Yahoo's adjusted floats carry
# ~1e-11 relative noise; 1e-6 absolute is far below any tick size).
OHLC_TOLERANCE = 1e-6

STATUS_SUCCESS = "SUCCESS"
STATUS_WARNING = "WARNING"
STATUS_FAILED = "FAILED"


@dataclass
class ValidationResult:
    """Everything the quality report needs to know about one stock."""

    symbol: str
    company_name: str = ""
    rows: int = 0
    start_date: str = ""
    end_date: str = ""
    missing_rows: int = 0
    duplicate_rows: int = 0
    invalid_ohlc_rows: int = 0
    invalid_numeric_rows: int = 0
    negative_price_rows: int = 0
    invalid_volume_rows: int = 0
    unsorted_date_rows: int = 0
    missing_percentage: dict[str, float] = field(default_factory=dict)
    min_close: float = float("nan")
    max_close: float = float("nan")
    avg_volume: float = float("nan")
    status: str = STATUS_FAILED
    error_message: str = ""
    notes: list[str] = field(default_factory=list)

    @property
    def is_usable(self) -> bool:
        """True when the frame may be written to ``data/raw`` (SUCCESS or WARNING)."""
        return self.status in (STATUS_SUCCESS, STATUS_WARNING)

    def to_report_row(self) -> dict[str, object]:
        """Flatten into the ``data_quality_report.csv`` schema."""
        return {
            "symbol": self.symbol,
            "company_name": self.company_name,
            "rows": self.rows,
            "start_date": self.start_date,
            "end_date": self.end_date,
            "missing_rows": self.missing_rows,
            "duplicate_rows": self.duplicate_rows,
            "invalid_ohlc_rows": self.invalid_ohlc_rows,
            "invalid_numeric_rows": self.invalid_numeric_rows,
            "negative_price_rows": self.negative_price_rows,
            "invalid_volume_rows": self.invalid_volume_rows,
            "min_close": self.min_close,
            "max_close": self.max_close,
            "avg_volume": self.avg_volume,
            "status": self.status,
            "error_message": self.error_message,
        }


def has_canonical_schema(frame: pd.DataFrame) -> bool:
    return all(col in frame.columns for col in REQUIRED_COLUMNS)


def resolve_duplicate_dates(frame: pd.DataFrame) -> tuple[pd.DataFrame, int]:
    """Keep the last occurrence of each duplicated ``Date`` and sort ascending.

    Returns the cleaned frame and the number of rows that were dropped.

    Deterministic rule (documented in data/README.md): a repeated trading date
    is resolved by preferring the *later* row in source order, then sorting by
    date so the series is chronological.
    """
    df = frame.copy()
    before = len(df)
    df = df.drop_duplicates(subset="Date", keep="last")
    df = df.sort_values("Date", kind="mergesort")  # stable sort
    return df.reset_index(drop=True), before - len(df)


def validate_frame(
    frame: pd.DataFrame,
    settings: Settings,
    symbol: str,
    company_name: str = "",
) -> tuple[pd.DataFrame, ValidationResult]:
    """Validate (and deterministically de-duplicate) one stock's raw frame.

    Args:
        frame: provider frame already using the canonical schema.
        settings: thresholds and policy from :mod:`config.config`.
        symbol / company_name: identity carried through to the report.

    Returns:
        ``(clean_df, result)``.  ``clean_df`` is None-shaped (empty) when the
        status is FAILED and the frame must not be persisted.

    Raises:
        ValueError: if the canonical schema is missing — the caller (download
            manager) converts that into a FAILED result per stock.
    """
    result = ValidationResult(symbol=symbol, company_name=company_name)

    if not has_canonical_schema(frame):
        missing = [c for c in REQUIRED_COLUMNS if c not in frame.columns]
        raise ValueError(f"{symbol}: missing required columns {missing}")

    df = frame.loc[:, list(REQUIRED_COLUMNS)].copy()

    # --- dates ----------------------------------------------------------
    df["Date"] = pd.to_datetime(df["Date"], errors="coerce")
    bad_dates = int(df["Date"].isna().sum())
    if bad_dates:
        result.notes.append(f"{bad_dates} unparseable dates")
    df = df.dropna(subset=["Date"])

    if df.empty:
        result.status = STATUS_FAILED
        result.error_message = "no parsable rows"
        return df, result

    # Unsorted input: count once, then sort (stable) so downstream is ordered.
    if not df["Date"].is_monotonic_increasing:
        result.unsorted_date_rows = int((df["Date"].diff() < pd.Timedelta(0)).sum())
        result.notes.append("input dates were not sorted; sorted ascending")
    df = df.sort_values("Date", kind="mergesort").reset_index(drop=True)

    # Duplicate dates -> deterministic keep-last rule (counted, never silent).
    df, dropped = resolve_duplicate_dates(df)
    result.duplicate_rows = dropped
    if dropped:
        result.notes.append(f"{dropped} duplicate dates resolved (keep last)")

    result.rows = len(df)
    result.start_date = df["Date"].min().strftime("%Y-%m-%d")
    result.end_date = df["Date"].max().strftime("%Y-%m-%d")

    # --- numeric coercion ------------------------------------------------
    # Distinguish three failure modes before overwriting the data:
    #   * non-numeric  -> value present but unparseable ("abc", "")
    #   * non-finite   -> +inf / -inf
    #   * missing      -> genuinely absent (NaN/None)
    non_numeric_mask = pd.Series(False, index=df.index)
    non_finite_mask = pd.Series(False, index=df.index)
    for col in REQUIRED_COLUMNS[1:]:
        original = df[col]
        numeric = pd.to_numeric(original, errors="coerce")
        present = original.notna()
        if pd.api.types.is_numeric_dtype(original):
            non_finite_mask |= present & ~np.isfinite(original.astype("float64", copy=False))
        non_numeric_mask |= present & numeric.isna()
        df[col] = numeric.replace([np.inf, -np.inf], np.nan)

    # --- missing values --------------------------------------------------
    missing_per_col = {col: int(df[col].isna().sum()) for col in REQUIRED_COLUMNS[1:]}
    result.missing_percentage = {
        col: round(100.0 * count / result.rows, 4) for col, count in missing_per_col.items()
    }
    any_missing = df[list(REQUIRED_COLUMNS[1:])].isna().any(axis=1)
    result.missing_rows = int(any_missing.sum())

    # --- invalid numeric: non-numeric, non-finite, negative prices --------
    negative_prices = (df[list(PRICE_COLUMNS)] < 0).any(axis=1)
    result.negative_price_rows = int(negative_prices.sum())

    volume_bad = df["Volume"].isna() | (df["Volume"] < 0)
    result.invalid_volume_rows = int(volume_bad.sum())

    invalid_numeric_mask = non_numeric_mask | non_finite_mask | negative_prices
    result.invalid_numeric_rows = int(invalid_numeric_mask.sum())

    # --- OHLC invariants -------------------------------------------------
    ohlc_ok = df[list(PRICE_COLUMNS)].notna().all(axis=1)
    high_violation = pd.Series(False, index=df.index)
    low_violation = pd.Series(False, index=df.index)
    if ohlc_ok.any():
        sub = df.loc[ohlc_ok, list(PRICE_COLUMNS)]
        row_max = sub[["Open", "Close", "Low"]].max(axis=1)
        row_min = sub[["Open", "Close", "Low"]].min(axis=1)
        high_violation.loc[ohlc_ok] = sub["High"] < (row_max - OHLC_TOLERANCE)
        low_violation.loc[ohlc_ok] = sub["Low"] > (row_min + OHLC_TOLERANCE)
    result.invalid_ohlc_rows = int((high_violation | low_violation).sum())

    # --- summary statistics ---------------------------------------------
    close = df["Close"].dropna()
    volume = df["Volume"].dropna()
    result.min_close = float(close.min()) if not close.empty else float("nan")
    result.max_close = float(close.max()) if not close.empty else float("nan")
    result.avg_volume = float(volume.mean()) if not volume.empty else float("nan")

    # --- status decision --------------------------------------------------
    _decide_status(result, settings)
    if not result.is_usable:
        return df.iloc[0:0], result
    return df, result


def _decide_status(result: ValidationResult, settings: Settings) -> None:
    """Map collected findings to SUCCESS / WARNING / FAILED."""
    if result.rows == 0:
        result.status = STATUS_FAILED
        result.error_message = result.error_message or "no rows after validation"
        return

    if result.rows < settings.min_required_rows:
        msg = (
            f"only {result.rows} rows < MIN_REQUIRED_ROWS={settings.min_required_rows}"
        )
        if settings.strict_min_history:
            result.status = STATUS_FAILED
            result.error_message = msg
            return
        result.notes.append(msg)
        result.status = STATUS_WARNING

    problems: list[str] = []
    if result.missing_rows:
        problems.append(f"missing_rows={result.missing_rows}")
    if result.duplicate_rows:
        problems.append(f"duplicate_rows={result.duplicate_rows}")
    if result.invalid_ohlc_rows:
        problems.append(f"invalid_ohlc_rows={result.invalid_ohlc_rows}")
    if result.invalid_numeric_rows:
        problems.append(f"invalid_numeric_rows={result.invalid_numeric_rows}")
    if result.negative_price_rows:
        problems.append(f"negative_price_rows={result.negative_price_rows}")
    if result.invalid_volume_rows:
        problems.append(f"invalid_volume_rows={result.invalid_volume_rows}")
    if result.unsorted_date_rows:
        problems.append(f"unsorted_dates={result.unsorted_date_rows}")

    if problems:
        result.status = STATUS_WARNING
        suffix = "; ".join(result.notes)
        result.error_message = "; ".join(problems) + (f" | {suffix}" if suffix else "")
    elif result.status == STATUS_WARNING:
        # Only the min-history note triggered the warning — surface it.
        result.error_message = "; ".join(result.notes)
    else:
        result.status = STATUS_SUCCESS
        result.error_message = ""


def validate_raw_file(
    path: Path,
    settings: Settings,
    symbol: str,
    company_name: str = "",
) -> tuple[pd.DataFrame | None, ValidationResult]:
    """Read an existing raw CSV and validate it (used for resume/skip checks).

    Returns ``(frame, result)``; ``frame`` is ``None`` when the file is missing
    or unreadable — callers treat that as "must download".
    """
    if not path.exists():
        return None, ValidationResult(
            symbol=symbol,
            company_name=company_name,
            status=STATUS_FAILED,
            error_message="file not found",
        )
    try:
        frame = pd.read_csv(path)
    except Exception as exc:
        return None, ValidationResult(
            symbol=symbol,
            company_name=company_name,
            status=STATUS_FAILED,
            error_message=f"unreadable CSV: {type(exc).__name__}: {exc}",
        )
    try:
        clean, result = validate_frame(frame, settings, symbol, company_name)
    except ValueError as exc:
        return None, ValidationResult(
            symbol=symbol,
            company_name=company_name,
            status=STATUS_FAILED,
            error_message=str(exc),
        )
    if not result.is_usable:
        return None, result
    return clean, result
