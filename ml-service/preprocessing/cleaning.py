"""Cleaning: turn a raw per-stock CSV into a tidy, validated OHLCV table.

This module is deliberately conservative.  It repairs *structural* problems
(schema, date parsing, sorting, duplicate dates, fully-empty rows) and makes
numeric coercion explicit.  It does NOT impute prices, does NOT forward-fill
missing bars, and does NOT drop suspicious-but-valid rows silently — the
acquisition layer's validation reports already captured those, and raw files
are never mutated here.

Missing-value policy
--------------------
NaN cells are preserved.  Feature engineering (rolling indicators) produces
warm-up NaNs; those are removed only at window-building time (see
:mod:`preprocessing.sequences`).  If you need gap handling later it must be an
explicit, documented step after cleaning — never implicit.
"""

from __future__ import annotations

import argparse
import json
import logging
import sys
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import pandas as pd

from config.config import CANONICAL_COLUMNS, Settings

logger = logging.getLogger(__name__)


@dataclass
class CleanReport:
    """Summary of what cleaning did to one stock's table."""

    symbol: str
    rows_in: int = 0
    rows_out: int = 0
    dropped_duplicate_dates: int = 0
    dropped_unparsable_dates: int = 0
    dropped_empty_rows: int = 0
    coerced_numeric_cells: int = 0
    warnings: list[str] = field(default_factory=list)


def _coerce_numeric(df: pd.DataFrame) -> tuple[pd.DataFrame, int]:
    """Best-effort numeric coercion; count cells that were unparseable text."""
    changed = 0
    for col in CANONICAL_COLUMNS[1:]:
        if df[col].dtype == object:
            coerced = pd.to_numeric(df[col], errors="coerce")
            changed += int((coerced.isna() & df[col].notna()).sum())
            df[col] = coerced
    return df, changed


def clean_ohlcv(
    frame: pd.DataFrame,
    symbol: str,
    settings: Settings | None = None,
) -> tuple[pd.DataFrame, CleanReport]:
    """Validate and tidy one stock's OHLCV frame in place-style (copy).

    Guarantees on success:
        * canonical columns ``Date,Open,High,Low,Close,Volume``
        * ``Date`` is ``datetime64``, naive, strictly chronological, unique
        * columns are numeric (unparseable text -> NaN, counted)
        * no fully-empty rows

    Rows that cannot be salvaged (unparseable date, fully empty) are dropped
    and *counted* — never silently.  Structural problems that indicate a bad
    acquisition (e.g. missing canonical columns) raise ``ValueError`` so the
    caller can decide whether to abort a stock.

    Args:
        frame: provider/normalized OHLCV frame (canonical schema preferred).
        symbol: identity carried into the report (and log lines).
        settings: optional config; when given, enforces
            ``min_required_rows`` after cleaning (raise when
            ``strict_min_history`` is on, log a warning otherwise).

    Returns:
        ``(clean_df, report)`` sorted by Date ascending.
    """
    report = CleanReport(symbol=symbol)
    missing = [c for c in CANONICAL_COLUMNS if c not in frame.columns]
    if missing:
        raise ValueError(
            f"{symbol}: missing canonical columns {missing} — cannot clean"
        )
    df = frame.loc[:, list(CANONICAL_COLUMNS)].copy()
    report.rows_in = len(df)

    # --- dates -----------------------------------------------------------
    df["Date"] = pd.to_datetime(df["Date"], errors="coerce")
    bad_date_mask = df["Date"].isna()
    report.dropped_unparsable_dates = int(bad_date_mask.sum())
    df = df.loc[~bad_date_mask]
    df["Date"] = df["Date"].dt.tz_localize(None) if df["Date"].dt.tz is not None else df["Date"]

    if df.empty:
        raise ValueError(f"{symbol}: no parsable dates after cleaning")

    df = df.sort_values("Date", kind="mergesort")
    dup_mask = df["Date"].duplicated(keep="last")
    report.dropped_duplicate_dates = int(dup_mask.sum())
    df = df.loc[~dup_mask]
    df = df.drop_duplicates(subset="Date", keep="last").sort_values("Date", kind="mergesort")
    df = df.reset_index(drop=True)

    # Fully-empty rows (every OHLCV cell missing) are structural noise.
    empty_mask = df.loc[:, CANONICAL_COLUMNS[1:]].isna().all(axis=1)
    report.dropped_empty_rows = int(empty_mask.sum())
    df = df.loc[~empty_mask].reset_index(drop=True)

    # --- numerics ---------------------------------------------------------
    df, report.coerced_numeric_cells = _coerce_numeric(df)

    report.rows_out = len(df)
    if settings is not None and report.rows_out < settings.min_required_rows:
        if getattr(settings, "strict_min_history", False):
            raise ValueError(
                f"{symbol}: too few rows after cleaning "
                f"({report.rows_out} < {settings.min_required_rows})"
            )
        logger.warning(
            "%s: only %d rows remain (min_required_rows=%d)",
            symbol,
            report.rows_out,
            settings.min_required_rows,
        )
    logger.info(
        "%s: cleaned %d -> %d rows (dup_dates=%d bad_dates=%d empty=%d coercions=%d)",
        symbol,
        report.rows_in,
        report.rows_out,
        report.dropped_duplicate_dates,
        report.dropped_unparsable_dates,
        report.dropped_empty_rows,
        report.coerced_numeric_cells,
    )
    return df, report


def load_and_clean(
    path: Path,
    symbol: str,
    settings: Settings | None = None,
) -> tuple[pd.DataFrame, CleanReport]:
    """Read ``data/raw/<symbol>.csv`` and clean it for feature engineering.

    Intended as the standard ingestion entry point for the downstream
    training pipelines.
    """
    if not path.exists():
        raise FileNotFoundError(f"{symbol}: raw file not found: {path}")
    frame = pd.read_csv(path)
    return clean_ohlcv(frame, symbol, settings)


def prune_na_warmup(df: pd.DataFrame, feature_columns: list[str]) -> pd.DataFrame:
    """Drop the warm-up head where rolling indicators are still NaN.

    Called after feature engineering to keep the usable core of a stock while
    preserving all later rows (including rows that will become the labels'
    tail).  Rows are only sliced from the head, never from the middle.
    """
    keep = df.dropna(subset=feature_columns).index
    if len(keep) == 0:
        return df.iloc[0:0]
    return df.loc[min(keep):, :].reset_index(drop=True)


def validate_feature_table(df: pd.DataFrame, feature_columns: list[str]) -> None:
    """Raise ``ValueError`` if the engineered frame lacks required features."""
    missing = [c for c in feature_columns if c not in df.columns]
    if missing:
        raise ValueError(f"feature table missing columns: {missing}")
    if "Date" not in df.columns:
        raise ValueError("feature table missing Date column")


def assert_no_infinite(df: pd.DataFrame, feature_columns: list[str]) -> None:
    """Guard: rolling features must never contain ±inf."""
    leaked = df[feature_columns].isin([np.inf, -np.inf]).sum().sum()
    if leaked:
        raise ValueError(f"feature table contains {leaked} non-finite values")


# ============================================================================
# Historical stock-data INGESTION layer
# ============================================================================
# Reads raw OHLCV CSVs (any of the supported column spellings), validates every
# row against a strict financial-integrity checklist, and — ONLY when the file
# passes — writes the canonical clean table to ``data/processed/``.
#
# Policy: suspicious financial data is detected and reported, NEVER silently
# repaired, filtered away, or imputed.  The raw file is only ever read.

# Known column-name variations -> canonical schema.
# ``_norm_key`` strips everything that is not alphanumeric and upper-cases, so
# "adj close", "Adj Close", "Adj-Close", "ADJ_CLOSE" are all equivalent.
COLUMN_ALIASES: dict[str, str] = {
    "DATE": "Date",
    "TIMESTAMP": "Date",
    "OPEN": "Open",
    "HIGH": "High",
    "LOW": "Low",
    "CLOSE": "Close",
    "TOTTRDQTY": "Volume",   # NSE bhav-copy total traded quantity
    "VOLUME": "Volume",
}

# Calendar-day gap after which a missing session is considered suspicious.
# A normal Friday->Monday span is 3 calendar days; 4+ hints at a missing block.
DEFAULT_DATE_GAP_THRESHOLD_DAYS = 4

# Relative tolerance for OHLC relationship checks.  Yahoo/NSE adjusted prices
# carry float64 rounding noise (~1e-13 rupee); real quote violations are at
# least a paise (0.01).  1e-6 relative sits far between the two.
_PRICE_TOLERANCE_REL = 1e-6

_ISSUE_INFO = "INFO"
_ISSUE_WARNING = "WARNING"
_ISSUE_ERROR = "ERROR"


@dataclass
class Issue:
    """One detected problem (or informational note) during validation."""

    code: str
    severity: str              # INFO | WARNING | ERROR
    message: str
    count: int = 0
    samples: list[str] = field(default_factory=list)

    def as_dict(self) -> dict[str, object]:
        return {
            "code": self.code,
            "severity": self.severity,
            "message": self.message,
            "count": self.count,
            "samples": self.samples[:10],
        }


def _norm_key(name: object) -> str:
    """Case/whitespace/punctuation-insensitive column key ('' for empties)."""
    text = "" if name is None else str(name)
    return "".join(ch for ch in text.upper() if ch.isalnum())


def normalize_columns(
    frame: pd.DataFrame,
) -> tuple[pd.DataFrame, dict[str, list[str]]]:
    """Map supported column spellings onto ``Date,Open,High,Low,Close,Volume``.

    Returns::

        (renamed_frame, {"column_mapping": {original: canonical},
                         "dropped_columns": [unused columns]})

    Extra columns (e.g. ``Adj Close``, ``Symbol``) are not part of the schema;
    they are reported as dropped and never written to the clean output.
    ``VOLUME`` takes precedence over ``TOTTRDQTY`` when both are present.
    """
    mapping: dict[str, str] = {}
    order: list[tuple[str, str]] = []
    for original in frame.columns:
        key = _norm_key(original)
        canonical = COLUMN_ALIASES.get(key)
        if canonical is not None and canonical not in mapping.values():
            mapping[original] = canonical
            order.append((original, canonical))

    if "Volume" in mapping.values():
        explicit = [o for o in mapping if _norm_key(o) == "VOLUME"]
        removed: list[str] = []
        if explicit:
            keep = explicit[0]
            for original, canonical in list(order):
                if original != keep and canonical == "Volume":
                    mapping.pop(original)
                    removed.append(original)
        for original in removed:
            order = [(o, c) for (o, c) in order if o != original]

    dropped = [c for c in frame.columns if c not in mapping]
    renamed = frame.rename(columns=mapping)
    return renamed, {"column_mapping": dict(mapping), "dropped_columns": dropped}


@dataclass
class IngestionReport:
    """Validation outcome for one source CSV.

    Covers the contract from the ingestion spec: row count, date range, trading
    days, missing values, duplicate count, invalid numerical values, invalid
    OHLC relationships, plus the detailed per-issue list.
    """

    symbol: str
    source: str = ""
    passed: bool = False
    row_count: int = 0
    date_range: dict[str, str] = field(default_factory=dict)
    trading_days: int = 0
    missing_dates: int = 0
    missing_values: dict[str, int] = field(default_factory=dict)
    duplicate_count: int = 0
    invalid_numerical_values: dict[str, int] = field(default_factory=dict)
    negative_prices: int = 0
    invalid_volume: dict[str, int] = field(default_factory=dict)
    invalid_ohlc_relationships: dict[str, int] = field(default_factory=dict)
    column_mapping: dict[str, str] = field(default_factory=dict)
    dropped_columns: list[str] = field(default_factory=list)
    issues: list[Issue] = field(default_factory=list)

    @property
    def total_missing(self) -> int:
        return int(sum(self.missing_values.values()))

    @property
    def total_invalid_numeric(self) -> int:
        return int(sum(self.invalid_numerical_values.values()))

    def _add(self, code: str, severity: str, message: str, count: int, samples: list[str]) -> None:
        self.issues.append(Issue(code=code, severity=severity, message=message,
                                 count=count, samples=samples))

    def as_dict(self) -> dict[str, object]:
        return {
            "symbol": self.symbol,
            "source": self.source,
            "passed": self.passed,
            "row_count": self.row_count,
            "date_range": self.date_range,
            "trading_days": self.trading_days,
            "missing_dates": self.missing_dates,
            "missing_values": {**self.missing_values, "total": self.total_missing},
            "duplicate_count": self.duplicate_count,
            "invalid_numerical_values": {**self.invalid_numerical_values, "total": self.total_invalid_numeric},
            "negative_prices": self.negative_prices,
            "invalid_volume": self.invalid_volume,
            "invalid_ohlc_relationships": self.invalid_ohlc_relationships,
            "column_mapping": self.column_mapping,
            "dropped_columns": self.dropped_columns,
            "issues": [issue.as_dict() for issue in self.issues],
        }

    def to_json(self) -> str:
        return json.dumps(self.as_dict(), indent=2)


def _sample_labels(frame: pd.DataFrame, mask: pd.Series, n: int = 6) -> list[str]:
    """For flagged rows, return up to ``n`` human-readable row labels."""
    idx = frame.index[mask].tolist()
    labels: list[str] = []
    if "Date" in frame.columns and frame["Date"].notna().any():
        try:
            dates = pd.to_datetime(frame["Date"], errors="coerce")
            labels = [f"{d.strftime('%Y-%m-%d')}" if pd.notna(d) else f"row {i}"
                      for i, d in zip(idx, dates.loc[idx])]
        except Exception:
            labels = [f"row {i}" for i in idx]
    return [str(x) for x in labels[:n]]


def validate_frame(
    frame: pd.DataFrame,
    symbol: str,
    source: str = "",
    gap_threshold_days: int = DEFAULT_DATE_GAP_THRESHOLD_DAYS,
    ohlcv_columns: tuple[str, ...] = CANONICAL_COLUMNS,
    price_tolerance_rel: float = _PRICE_TOLERANCE_REL,
) -> IngestionReport:
    """Run the full financial-integrity checklist on a normalized frame.

    No data is mutated.  Every suspicious condition is recorded as an
    :class:`Issue`; ``report.passed`` is True only when there are no
    ERROR-severity issues.  The caller decides what to do with the report
    (write clean output, raise, log).

    OHLC relationship checks use a tiny RELATIVE tolerance so float64 noise on
    adjusted prices (e.g. 1e-13 rupee on a 800-rupee series) does not mask as
    corruption.  This is a measurement epsilon, NOT a data repair — genuine
    violations (typically >= 1 paise) still fail the file.
    """
    report = IngestionReport(symbol=symbol, source=source)
    normalized, meta = normalize_columns(frame)
    report.column_mapping = meta["column_mapping"]
    report.dropped_columns = meta["dropped_columns"]

    missing = [c for c in ohlcv_columns if c not in normalized.columns]
    if missing:
        report._add("MISSING_COLUMNS", _ISSUE_ERROR,
                    f"required columns missing after normalization: {missing}",
                    count=len(missing), samples=list(missing))
        return report

    work = normalized.loc[:, list(ohlcv_columns)].copy()
    report.row_count = len(work)

    # --- date parsing -------------------------------------------------------
    raw_dates = pd.to_datetime(work["Date"], errors="coerce")
    bad_date = raw_dates.isna()
    if int(bad_date.sum()):
        report._add("UNPARSEABLE_DATE", _ISSUE_ERROR,
                    "row(s) whose Date/TIMESTAMP could not be parsed",
                    count=int(bad_date.sum()), samples=_sample_labels(work, bad_date))

    # --- OHLCV numeric validity (no repair, no coercion to hide problems) ---
    for col in ohlcv_columns[1:]:
        series = work[col]
        coerced = pd.to_numeric(series, errors="coerce")
        invalid = series.notna() & coerced.isna()
        if int(invalid.sum()):
            report.invalid_numerical_values[col] = int(invalid.sum())
            report._add("INVALID_NUMERIC", _ISSUE_ERROR,
                        f"column {col}: {int(invalid.sum())} non-numeric value(s)",
                        count=int(invalid.sum()), samples=_sample_labels(work, invalid))
        work[col] = coerced  # local copy only, used for the checks below

    # --- missing OHLCV values ----------------------------------------------
    missing_values: dict[str, int] = {}
    for col in ohlcv_columns[1:]:
        n_missing = int(work[col].isna().sum())
        if n_missing:
            missing_values[col] = n_missing
    report.missing_values = missing_values
    if missing_values:
        report._add("MISSING_OHLCV", _ISSUE_ERROR,
                    f"missing OHLCV value(s): {missing_values}",
                    count=report.total_missing,
                    samples=[f"{c}:{n}" for c, n in missing_values.items()])

    # --- duplicates and chronological order ---------------------------------
    valid_dates = pd.Series(raw_dates[~bad_date]).dropna().drop_duplicates().sort_values()
    if valid_dates.empty:
        report._add("NO_DATA", _ISSUE_ERROR, "no valid Date rows to ingest",
                    count=0, samples=[])
        return report

    dup_mask = raw_dates[~bad_date].duplicated(keep="first")
    report.duplicate_count = int(dup_mask.sum())
    if report.duplicate_count:
        dup_idx = raw_dates[~bad_date][dup_mask]
        report._add("DUPLICATE_DATE", _ISSUE_ERROR,
                    f"{report.duplicate_count} duplicate date(s)",  # real
                    count=report.duplicate_count,
                    samples=[pd.Timestamp(d).strftime("%Y-%m-%d") for d in dup_idx.to_numpy()[:6]])

    report.trading_days = int(len(valid_dates))
    report.date_range = {
        "first": valid_dates.iloc[0].strftime("%Y-%m-%d"),
        "last": valid_dates.iloc[-1].strftime("%Y-%m-%d"),
    }

    # --- missing dates (unscheduled gaps beyond long weekends) --------------
    if len(valid_dates) > 1:
        gaps = valid_dates.diff().dt.days
        suspicious = gaps > gap_threshold_days
        n_gaps = int(suspicious.sum())
        report.missing_dates = n_gaps
        if n_gaps:
            examples = [
                f"{valid_dates.iloc[i-1].strftime('%Y-%m-%d')}->"
                f"{valid_dates.iloc[i].strftime('%Y-%m-%d')} ({int(gaps.iloc[i])}d)"
                for i in suspicious[suspicious].index
            ]
            report._add("MISSING_DATE_GAP", _ISSUE_WARNING,
                        f"{n_gaps} suspicious session gap(s) > {gap_threshold_days} calendar days",
                        count=n_gaps, samples=examples[:6])

    # --- financial-integrity relationships ----------------------------------
    o = work["Open"]; h = work["High"]; l = work["Low"]; c = work["Close"]; v = work["Volume"]

    ok = (o.notna() & h.notna() & l.notna() & c.notna())
    if ok.any():
        negative = ok & ((o < 0) | (h < 0) | (l < 0) | (c < 0))
        report.negative_prices = int(negative.sum())
        if report.negative_prices:
            report._add("NEGATIVE_PRICE", _ISSUE_ERROR,
                        f"{report.negative_prices} row(s) with negative price(s)",
                        count=report.negative_prices, samples=_sample_labels(work, negative))

        scale = pd.concat([o.abs(), h.abs(), l.abs(), c.abs()], axis=1).max(axis=1).clip(lower=1.0)
        tol = price_tolerance_rel * scale  # float-noise epsilon per row

        high_lt_low = ok & (h + tol < l)
        open_outside = ok & ((o > h + tol) | (o < l - tol))
        close_outside = ok & ((c > h + tol) | (c < l - tol))
        ohlc_issues = {
            "high_lt_low": int(high_lt_low.sum()),
            "open_outside_high_low": int(open_outside.sum()),
            "close_outside_high_low": int(close_outside.sum()),
        }
        report.invalid_ohlc_relationships = ohlc_issues
        total_rel = sum(ohlc_issues.values())
        if total_rel:
            report._add("OHLC_RELATIONSHIP", _ISSUE_ERROR,
                        f"invalid OHLC relationships: {ohlc_issues}",
                        count=total_rel,
                        samples=_sample_labels(work, high_lt_low | open_outside | close_outside))

    v_ok = v.notna()
    neg_vol = v_ok & (v < 0)
    n_neg_vol = int(neg_vol.sum())
    zero_vol = v_ok & (v == 0)
    n_zero_vol = int(zero_vol.sum())
    report.invalid_volume = {"negative": n_neg_vol, "zero": n_zero_vol}
    if n_neg_vol:
        report._add("NEGATIVE_VOLUME", _ISSUE_ERROR,
                    f"{n_neg_vol} row(s) with negative Volume",
                    count=n_neg_vol, samples=_sample_labels(work, neg_vol))
    if n_zero_vol:
        all_zero = bool(v_ok.all() and n_zero_vol == int(v_ok.sum()))
        severity = _ISSUE_ERROR if all_zero else _ISSUE_WARNING
        report._add(
            "ZERO_VOLUME", severity,
            f"{n_zero_vol} row(s) with Volume == 0"
            + (" (entire series has no volume)" if all_zero else ""),
            count=n_zero_vol, samples=_sample_labels(work, zero_vol),
        )

    # --- informational note (only when something was normalized) ------------
    if meta["column_mapping"] or meta["dropped_columns"]:
        report._add("NORMALIZED", _ISSUE_INFO,
                    f"column mapping {meta['column_mapping']}; "
                    f"dropped {meta['dropped_columns']}",
                    count=len(meta["column_mapping"]) + len(meta["dropped_columns"]),
                    samples=[])

    report.passed = not any(issue.severity == _ISSUE_ERROR for issue in report.issues)
    return report


def _to_clean_output(frame: pd.DataFrame) -> pd.DataFrame:
    """Sort chronologically and keep only the canonical columns.

    Safe to call only on a frame that already passed validation.
    """
    normalized, _ = normalize_columns(frame)
    clean = normalized.loc[:, list(CANONICAL_COLUMNS)].copy()
    clean["Date"] = pd.to_datetime(clean["Date"], errors="coerce")
    clean = clean.dropna(subset=["Date"])
    clean = clean.drop_duplicates(subset="Date", keep="first")
    clean = clean.sort_values("Date", kind="mergesort").reset_index(drop=True)
    return clean


def read_raw_csv(path: str | Path) -> pd.DataFrame:
    """Read one historical OHLCV CSV into a raw pandas frame (no mutation)."""
    path = Path(path)
    if not path.exists():
        raise FileNotFoundError(f"raw CSV not found: {path}")
    return pd.read_csv(path)


class IngestionValidationError(Exception):
    """Raised in strict mode when a source CSV fails validation."""

    def __init__(self, report: IngestionReport) -> None:
        self.report = report
        super().__init__(f"{report.symbol}: ingestion failed validation "
                         f"({len(report.issues)} issue(s))")


def validate_csv(
    path: str | Path,
    symbol: str | None = None,
    gap_threshold_days: int = DEFAULT_DATE_GAP_THRESHOLD_DAYS,
) -> IngestionReport:
    """Validate a raw CSV file against the financial-integrity checklist."""
    path = Path(path)
    frame = read_raw_csv(path)
    return validate_frame(
        frame, symbol or path.stem, source=str(path),
        gap_threshold_days=gap_threshold_days,
    )


def ingest_csv(
    path: str | Path,
    symbol: str | None = None,
    processed_dir: str | Path | None = None,
    report_dir: str | Path | None = None,
    strict: bool = True,
    force: bool = False,
    write: bool = True,
    gap_threshold_days: int = DEFAULT_DATE_GAP_THRESHOLD_DAYS,
) -> tuple[IngestionReport, Path | None]:
    """Validate ``path`` and, if it passes, write the clean table.

    * ``raw`` is only ever READ — its file is never modified.
    * Clean output goes to ``processed_dir/<symbol>.csv`` (never ``raw_dir``).
    * The validation report (JSON) is always written to ``report_dir``.
    * Strict mode: a failing file raises :class:`IngestionValidationError`.
    * ``force=True`` writes the clean output even when validation fails —
      the values are still copied verbatim (no repair of any kind).

    Returns ``(report, output_path_or_None)``.
    """
    path = Path(path).resolve()
    settings = Settings()
    processed_dir = Path(processed_dir or settings.processed_dir)
    report_dir = Path(report_dir or processed_dir / "reports")
    symbol = symbol or path.stem

    frame = read_raw_csv(path)
    report = validate_frame(frame, symbol, source=str(path),
                            gap_threshold_days=gap_threshold_days)

    report_dir.mkdir(parents=True, exist_ok=True)
    report_path = report_dir / f"{symbol}.ingestion_report.json"
    report_path.write_text(report.to_json() + "\n", encoding="utf-8")

    out_path: Path | None = None
    if write and (report.passed or force):
        processed_dir.mkdir(parents=True, exist_ok=True)
        out_path = processed_dir / f"{symbol}.csv"
        _to_clean_output(frame).to_csv(out_path, index=False)
        logger.info("%s: clean output written -> %s", symbol, out_path)

    if strict and not report.passed:
        raise IngestionValidationError(report)
    return report, out_path


def ingest_directory(
    raw_dir: str | Path,
    processed_dir: str | Path | None = None,
    report_dir: str | Path | None = None,
    strict: bool = True,
    force: bool = False,
    gap_threshold_days: int = DEFAULT_DATE_GAP_THRESHOLD_DAYS,
) -> dict[str, object]:
    """Ingest every ``*.csv`` in ``raw_dir`` (bulk load of ``data/raw/*``).

    A failing file never aborts the run; failures are collected and returned.
    Returns a summary dict with per-symbol reports embedded as JSON.
    """
    settings = Settings()
    processed_dir = Path(processed_dir or settings.processed_dir)
    raw_dir = Path(raw_dir)
    files = sorted(raw_dir.glob("*.csv"))
    if not files:
        raise FileNotFoundError(f"no *.csv files under {raw_dir}")

    results: list[dict[str, object]] = []
    processed: int = 0
    for fpath in files:
        try:
            report, out = ingest_csv(
                fpath, symbol=fpath.stem, processed_dir=processed_dir,
                report_dir=report_dir, strict=False, force=force,
                gap_threshold_days=gap_threshold_days,
            )
            results.append(report.as_dict())
            processed += int(out is not None)
            logger.info("%s: %s rows=%d", report.symbol,
                        "OK" if report.passed else "FAILED", report.row_count)
        except Exception as exc:  # noqa: BLE001 - never abort the bulk run
            logger.exception("%s: unexpected ingestion error", fpath.stem)
            results.append({
                "symbol": fpath.stem, "source": str(fpath), "passed": False,
                "message": f"{type(exc).__name__}: {exc}",
            })
    failed = [r["symbol"] for r in results if not r["passed"]]
    if failed:
        logger.warning("failed %d/%d: %s", len(failed), len(results), failed)
    return {"total": len(results), "passed": len(results) - len(failed),
            "failed": failed, "processed_written": processed, "results": results}


# ----------------------------------------------------------------------------
# CLI:   python -m preprocessing.cleaning --input data/raw/reliance.csv
# Exit codes: 0 = all passed; 1 = validation issues; 2 = bad usage/missing file
# ----------------------------------------------------------------------------
def build_parser(prog: str = "python -m preprocessing.cleaning") -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog=prog,
        description="Validate and ingest raw historical OHLCV CSVs. "
                    "Writes clean tables to data/processed/ and JSON reports; "
                    "never modifies raw data and never repairs suspicious values.",
    )
    parser.add_argument("--input", required=True,
                        help="raw CSV file or a directory of *.csv (e.g. data/raw)")
    parser.add_argument("--symbol", default=None, help="output symbol (file mode only)")
    parser.add_argument("--processed-dir", default=None,
                        help="clean output directory (default data/processed)")
    parser.add_argument("--report-dir", default=None,
                        help="report directory (default <processed-dir>/reports)")
    parser.add_argument("--no-strict", action="store_true",
                        help="do not raise on validation failure (report still written)")
    parser.add_argument("--force", action="store_true",
                        help="write clean output even when validation fails (values copied verbatim)")
    parser.add_argument("--gap-threshold", type=int, default=DEFAULT_DATE_GAP_THRESHOLD_DAYS,
                        help="calendar-day gap that flags a missing session")
    parser.add_argument("--json", action="store_true", help="print the JSON summary instead of text")
    return parser


def _print_text_summary(report: IngestionReport) -> None:
    line = (f"{report.symbol:24s} {'OK ' if report.passed else 'FAIL'}  "
            f"rows={report.row_count:5d}  trading_days={report.trading_days:5d}  "
            f"range={report.date_range.get('first', '-')}.."
            f"{report.date_range.get('last', '-')}  "
            f"dup={report.duplicate_count}  missing={report.total_missing}  "
            f"invalid_numeric={report.total_invalid_numeric}  "
            f"ohlc_bad={sum(report.invalid_ohlc_relationships.values())}")
    print(line)
    for issue in report.issues:
        if issue.severity == _ISSUE_INFO:
            continue
        print(f"    [{issue.severity}] {issue.code}: {issue.message}")
        for sample in issue.samples:
            print(f"        {sample}")


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    input_path = Path(args.input)
    if not input_path.exists():
        print(f"error: input not found: {input_path}", file=sys.stderr)
        return 2

    strict = not args.no_strict
    try:
        if input_path.is_dir():
            summary = ingest_directory(
                input_path, processed_dir=args.processed_dir,
                report_dir=args.report_dir, strict=strict, force=args.force,
                gap_threshold_days=args.gap_threshold,
            )
            if args.json:
                print(json.dumps(summary, indent=2))
            else:
                print(f"ingested {summary['total']} file(s): "
                      f"{summary['passed']} passed, {len(summary['failed'])} failed, "
                      f"{summary['processed_written']} clean file(s) written")
                for fail in summary["failed"]:
                    print(f"    FAILED: {fail}")
            return 0 if summary["failed"] == [] else 1

        report, out_path = ingest_csv(
            input_path, symbol=args.symbol, processed_dir=args.processed_dir,
            report_dir=args.report_dir, strict=strict, force=args.force,
            gap_threshold_days=args.gap_threshold,
        )
        if args.json:
            print(json.dumps(report.as_dict(), indent=2))
        else:
            _print_text_summary(report)
            if out_path:
                print(f"clean output: {out_path}")
        return 0 if report.passed else 1
    except IngestionValidationError as exc:
        print(f"error: {exc}", file=sys.stderr)
        print(json.dumps(exc.report.as_dict(), indent=2))
        return 1
    except Exception as exc:  # noqa: BLE001 - CLI should always exit cleanly
        print(f"error: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())