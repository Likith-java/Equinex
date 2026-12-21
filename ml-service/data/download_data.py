#!/usr/bin/env python3
"""Historical OHLCV acquisition pipeline.

Usage
-----
    python data/download_data.py                 # full universe, resume-aware
    python data/download_data.py --limit 20      # first 20 symbols (smoke test)
    python data/download_data.py --force         # redownload everything
    python data/download_data.py --start 2018-01-01 --end 2025-01-01

Behaviour contract
------------------
* Reads the universe from ``data/stock_universe.csv`` — the stock list is
  NEVER hardcoded here, so expanding 200 -> 300 stocks is a CSV edit.
* One stock failing (network, delisted ticker, bad data) never aborts the
  batch; the failure is recorded and processing continues.
* Resumable: an existing raw CSV that re-validates is skipped unless
  ``--force`` is given.  Valid raw data is never deleted.
* Retries are bounded (``MAX_RETRIES`` with exponential backoff) — no
  infinite loops.
* Raw files are written per stock under ``data/raw/`` and are never
  overwritten by processed/cleaned data.

Cross-stock rule (critical for later sequence generation)
---------------------------------------------------------
This script only ever touches ONE stock at a time.  Downstream stages must
load each stock separately, build that stock's windows, and only then combine
the resulting sequences.  Concatenating stocks and rolling over the result
would create sequences that silently span two different companies.
"""

from __future__ import annotations

import argparse
import json
import logging
import sys
import time
from dataclasses import dataclass, replace
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd

# Allow ``python data/download_data.py`` from anywhere: put the project root
# on sys.path so ``config`` and ``data`` packages resolve.
_PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(_PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(_PROJECT_ROOT))

from config.config import Settings, ensure_directories, get_settings  # noqa: E402
from data.providers import DownloadResult, MarketDataProvider, create_provider  # noqa: E402
from data.validation import (  # noqa: E402
    STATUS_FAILED,
    STATUS_SUCCESS,
    STATUS_WARNING,
    ValidationResult,
    validate_frame,
    validate_raw_file,
)

logger = logging.getLogger("download_data")

REPORT_COLUMNS = [
    "symbol",
    "company_name",
    "rows",
    "start_date",
    "end_date",
    "missing_rows",
    "duplicate_rows",
    "invalid_ohlc_rows",
    "invalid_numeric_rows",
    "negative_price_rows",
    "invalid_volume_rows",
    "min_close",
    "max_close",
    "avg_volume",
    "status",
    "error_message",
]


@dataclass(frozen=True)
class UniverseEntry:
    """One row of ``stock_universe.csv``."""

    symbol: str
    company_name: str
    exchange: str


# ---------------------------------------------------------------------------
# Universe
# ---------------------------------------------------------------------------
def load_universe(path: Path) -> list[UniverseEntry]:
    """Read the externally configured stock universe.

    Raises:
        FileNotFoundError / ValueError: misconfigured universe — fail fast,
            before any network call happens.
    """
    if not path.exists():
        raise FileNotFoundError(f"stock universe not found: {path}")
    df = pd.read_csv(path, dtype=str, keep_default_na=False)
    required = {"symbol", "company_name", "exchange"}
    missing = required - set(df.columns)
    if missing:
        raise ValueError(f"{path} is missing required columns: {sorted(missing)}")
    entries = [
        UniverseEntry(
            symbol=row["symbol"].strip(),
            company_name=row["company_name"].strip(),
            exchange=row["exchange"].strip(),
        )
        for _, row in df.iterrows()
        if row["symbol"].strip()
    ]
    if not entries:
        raise ValueError(f"{path} contains no symbols")
    # Deterministic order: file order preserved, duplicates dropped on symbol.
    seen: set[str] = set()
    unique: list[UniverseEntry] = []
    for entry in entries:
        if entry.symbol in seen:
            logger.warning("duplicate symbol in universe ignored: %s", entry.symbol)
            continue
        seen.add(entry.symbol)
        unique.append(entry)
    return unique


# ---------------------------------------------------------------------------
# Download with bounded retries
# ---------------------------------------------------------------------------
def download_with_retry(
    provider: MarketDataProvider,
    symbol: str,
    start_date: str,
    end_date: str,
    settings: Settings,
) -> DownloadResult:
    """Try up to ``MAX_RETRIES`` times with exponential backoff, then give up.

    No infinite loops: after the final attempt the last error is returned and
    the caller marks the stock FAILED and moves on.
    """
    attempts = settings.max_retries + 1  # max_retries=3 -> 1 initial + 3 retries
    last: DownloadResult = DownloadResult(frame=None, error="not attempted")
    for attempt in range(1, attempts + 1):
        last = provider.download(symbol, start_date, end_date)
        if last.ok:
            if attempt > 1:
                logger.info("%s: succeeded on attempt %d/%d", symbol, attempt, attempts)
            return last
        if attempt < attempts:
            delay = settings.retry_delay * (2 ** (attempt - 1))
            logger.warning(
                "%s: attempt %d/%d failed (%s); retrying in %.1fs",
                symbol,
                attempt,
                attempts,
                last.error,
                delay,
            )
            time.sleep(delay)
        else:
            logger.error("%s: all %d attempts failed (%s)", symbol, attempts, last.error)
    return last


# ---------------------------------------------------------------------------
# Raw persistence
# ---------------------------------------------------------------------------
def raw_path(settings: Settings, symbol: str) -> Path:
    return settings.raw_dir / f"{symbol}.csv"


def write_raw(frame: pd.DataFrame, path: Path) -> None:
    """Atomic write: temp file + replace, so a crash never leaves a half CSV."""
    tmp = path.with_suffix(".csv.tmp")
    frame.to_csv(tmp, index=False, date_format="%Y-%m-%d")
    tmp.replace(path)

# ---------------------------------------------------------------------------
# Per-stock processing
# ---------------------------------------------------------------------------
def process_stock(
    entry: UniverseEntry,
    provider: MarketDataProvider,
    settings: Settings,
    force: bool,
    start_date: str,
    end_date: str,
) -> ValidationResult:
    """Download (or reuse) one stock and return its validation result."""
    path = raw_path(settings, entry.symbol)

    # --- resume path: reuse a valid existing raw file ---------------------
    if not force and path.exists():
        existing, result = validate_raw_file(path, settings, entry.symbol, entry.company_name)
        if result.is_usable:
            logger.info(
                "%s: valid raw file exists (%d rows, %s..%s) — skipped",
                entry.symbol,
                result.rows,
                result.start_date,
                result.end_date,
            )
            result.notes.append("skipped (existing valid raw file)")
            return result
        logger.warning(
            "%s: existing raw file failed validation (%s) — re-downloading",
            entry.symbol,
            result.error_message,
        )

    # --- download ---------------------------------------------------------
    logger.info("%s: downloading %s..%s", entry.symbol, start_date, end_date or "latest")
    outcome = download_with_retry(provider, entry.symbol, start_date, end_date, settings)

    if not outcome.ok:
        # Never destroy raw data we already have: if an older valid file is
        # still on disk, keep it and say so instead of pretending the stock
        # vanished.
        if path.exists():
            existing, kept = validate_raw_file(path, settings, entry.symbol, entry.company_name)
            del existing
            if kept.is_usable:
                kept.error_message = f"re-download failed ({outcome.error}); kept existing raw file"
                kept.notes.append(kept.error_message)
                logger.warning("%s: %s", entry.symbol, kept.error_message)
                return kept
        return ValidationResult(
            symbol=entry.symbol,
            company_name=entry.company_name,
            status=STATUS_FAILED,
            error_message=f"download failed: {outcome.error}",
        )

    # --- validate ---------------------------------------------------------
    assert outcome.frame is not None
    try:
        clean, result = validate_frame(outcome.frame, settings, entry.symbol, entry.company_name)
    except ValueError as exc:
        return ValidationResult(
            symbol=entry.symbol,
            company_name=entry.company_name,
            status=STATUS_FAILED,
            error_message=str(exc),
        )

    if not result.is_usable:
        logger.error("%s: validation FAILED — %s", entry.symbol, result.error_message)
        return result

    # --- persist ----------------------------------------------------------
    write_raw(clean, path)
    logger.info(
        "%s: %s (%d rows, %s..%s, missing_rows=%d, dup=%d, bad_ohlc=%d)",
        entry.symbol,
        result.status,
        result.rows,
        result.start_date,
        result.end_date,
        result.missing_rows,
        result.duplicate_rows,
        result.invalid_ohlc_rows,
    )
    return result


# ---------------------------------------------------------------------------
# Reports
# ---------------------------------------------------------------------------
def write_reports(
    results: list[ValidationResult],
    settings: Settings,
    provider_name: str | None = None,
) -> dict[str, object]:
    """Write quality CSV + JSON summary + statistics + dataset metadata."""
    settings.report_dir.mkdir(parents=True, exist_ok=True)

    report_df = pd.DataFrame([r.to_report_row() for r in results], columns=REPORT_COLUMNS)
    report_path = settings.report_dir / "data_quality_report.csv"
    report_df.to_csv(report_path, index=False)

    successful = [r for r in results if r.status == STATUS_SUCCESS]
    warning = [r for r in results if r.status == STATUS_WARNING]
    failed = [r for r in results if r.status == STATUS_FAILED]
    usable = successful + warning

    dates = [(r.start_date, r.end_date) for r in usable if r.rows]
    earliest = min((d[0] for d in dates), default="")
    latest = max((d[1] for d in dates), default="")
    total_rows = sum(r.rows for r in usable)

    failure_reasons = {r.symbol: r.error_message for r in failed if r.error_message}

    summary = {
        "total_stocks": len(results),
        "successful_stocks": len(successful),
        "warning_stocks": len(warning),
        "failed_stocks": len(failed),
        "usable_stocks": len(usable),
        "total_rows": total_rows,
        "earliest_date": earliest,
        "latest_date": latest,
        "failure_reasons": failure_reasons,
    }
    _write_json(settings.report_dir / "data_quality_summary.json", summary)

    # --- dataset statistics (Phase 17) ------------------------------------
    rows_per_stock = sorted(r.rows for r in usable if r.rows)
    stats: dict[str, object] = {
        "number_of_stocks": len(results),
        "usable_stocks": len(usable),
        "total_observations": total_rows,
        "observations_per_stock": {r.symbol: r.rows for r in usable},
        "median_observations_per_stock": _median(rows_per_stock),
        "minimum_observations": rows_per_stock[0] if rows_per_stock else 0,
        "maximum_observations": rows_per_stock[-1] if rows_per_stock else 0,
        "earliest_date": earliest,
        "latest_date": latest,
        "stocks_with_warnings": sorted(r.symbol for r in warning),
        "stocks_with_failures": sorted(r.symbol for r in failed),
        "history_length_distribution": _history_distribution(rows_per_stock),
    }
    _write_json(settings.report_dir / "dataset_statistics.json", stats)

    # --- dataset metadata (Phase 25) --------------------------------------
    metadata = {
        "dataset_version": settings.dataset_version,
        "download_timestamp": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "data_source": provider_name or settings.data_source,
        "date_range": settings.date_range_label,
        "number_of_stocks": len(results),
        "number_of_rows": total_rows,
        "price_mode": settings.price_mode,
        "minimum_required_rows": settings.min_required_rows,
        "max_retries": settings.max_retries,
        "sequence_length_reserved": settings.sequence_length,
        "chronological_split_policy": {
            "train_end_date": settings.train_end_date,
            "validation_end_date": settings.validation_end_date,
            "test_end_date": settings.test_end_date,
            "rule": "chronological split only; scalers fit on train data only",
        },
    }
    _write_json(settings.report_dir / "dataset_metadata.json", metadata)
    return summary


def _median(values: list[int]) -> float:
    if not values:
        return 0.0
    n = len(values)
    mid = n // 2
    if n % 2:
        return float(values[mid])
    return (values[mid - 1] + values[mid]) / 2.0


def _history_distribution(rows_per_stock: list[int]) -> dict[str, int]:
    """Bucket stocks by amount of history — tells us if the dataset can feed
    deep learning (30-day windows need far more than 30 rows, but stable
    training wants years of data)."""
    buckets = {"<250 rows": 0, "250-499": 0, "500-999": 0, "1000-1499": 0, ">=1500": 0}
    for rows in rows_per_stock:
        if rows < 250:
            buckets["<250 rows"] += 1
        elif rows < 500:
            buckets["250-499"] += 1
        elif rows < 1000:
            buckets["500-999"] += 1
        elif rows < 1500:
            buckets["1000-1499"] += 1
        else:
            buckets[">=1500"] += 1
    return buckets


def _write_json(path: Path, payload: dict[str, object]) -> None:
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(payload, indent=2, sort_keys=False), encoding="utf-8")
    tmp.replace(path)


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------
def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python data/download_data.py",
        description="Download and validate historical OHLCV data for the stock universe.",
    )
    parser.add_argument("--force", action="store_true", help="redownload even when a valid raw file exists")
    parser.add_argument("--limit", type=int, default=None, metavar="N", help="process only the first N universe symbols")
    parser.add_argument("--start", type=str, default=None, help="override DATA_START_DATE (YYYY-MM-DD)")
    parser.add_argument("--end", type=str, default=None, help="override DATA_END_DATE (YYYY-MM-DD)")
    parser.add_argument("--universe", type=str, default=None, help="path to stock universe CSV")
    parser.add_argument("--provider", type=str, default="yfinance", help="data provider name (default: yfinance)")
    parser.add_argument("--log-level", type=str, default=None, help="DEBUG/INFO/WARNING/ERROR")
    return parser


def configure_logging(level: str) -> None:
    logging.basicConfig(
        level=getattr(logging, level.upper(), logging.INFO),
        format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
        datefmt="%H:%M:%S",
        force=True,
    )


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    settings = get_settings()
    configure_logging(args.log_level or settings.log_level)

    if args.universe:
        settings = replace(settings, universe_path=Path(args.universe))
    start_date = args.start or settings.data_start_date
    end_date = args.end or settings.data_end_date
    force = args.force
    limit = args.limit

    ensure_directories(settings)

    universe = load_universe(settings.universe_path)
    if limit is not None:
        if limit < 1:
            logger.error("--limit must be >= 1")
            return 2
        universe = universe[:limit]

    logger.info("universe: %s (%d stocks to process)", settings.universe_path, len(universe))
    logger.info("date range: %s | price mode: %s | force=%s", f"{start_date}..{end_date or 'latest'}", settings.price_mode, force)

    try:
        provider = create_provider(args.provider, settings)
    except KeyError as exc:
        logger.error("%s", exc)
        return 2
    logger.info("provider: %s", provider.name)
    results: list[ValidationResult] = []
    started = time.time()
    for index, entry in enumerate(universe, start=1):
        logger.info("[%d/%d] %s — %s", index, len(universe), entry.symbol, entry.company_name)
        try:
            result = process_stock(entry, provider, settings, force, start_date, end_date)
        except Exception:  # last-resort guard: one stock must never kill the batch
            logger.exception("%s: unexpected error — continuing", entry.symbol)
            result = ValidationResult(
                symbol=entry.symbol,
                company_name=entry.company_name,
                status=STATUS_FAILED,
                error_message="unexpected internal error (see log)",
            )
        results.append(result)

    summary = write_reports(results, settings, provider_name=provider.name)
    elapsed = time.time() - started
    logger.info(
        "done in %.1fs | stocks=%d success=%d warning=%d failed=%d rows=%d | reports in %s",
        elapsed,
        summary["total_stocks"],
        summary["successful_stocks"],
        summary["warning_stocks"],
        summary["failed_stocks"],
        summary["total_rows"],
        settings.report_dir,
    )
    # Exit 0 even with failures: partial datasets are valid, resumable output.
    # Exit 3 signals "nothing usable was produced" for CI to notice.
    return 0 if summary["usable_stocks"] else 3


if __name__ == "__main__":
    raise SystemExit(main())
