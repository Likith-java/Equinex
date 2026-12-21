"""yfinance-backed implementation of :class:`MarketDataProvider`.

Price treatment
---------------
``PRICE_MODE="adjusted"``  -> ``auto_adjust=True``: Yahoo applies split AND
dividend adjustments to Open/High/Low/Close alike, so intra-row OHLC
relationships remain valid and long histories are comparable across corporate
actions.

``PRICE_MODE="unadjusted"`` -> ``auto_adjust=False``: raw traded prices;
``Adj Close`` is dropped and never mixed into the OHLC columns.

Schema normalization
--------------------
Yahoo may return ``Datetime`` indexes, multi-level column headers, an
``Adj Close`` column, or miss entirely.  Everything is normalized to the
canonical schema before the frame leaves this module.
"""

from __future__ import annotations

import logging

import pandas as pd

from config.config import CANONICAL_COLUMNS, Settings
from data.providers.base import DownloadResult, MarketDataProvider

logger = logging.getLogger(__name__)

# Provider aliases we accept when normalizing to the canonical schema.
_COLUMN_ALIASES: dict[str, str] = {
    "date": "Date",
    "datetime": "Date",
    "open": "Open",
    "high": "High",
    "low": "Low",
    "close": "Close",
    "volume": "Volume",
    "adj close": "__ADJ_CLOSE_IGNORED__",
    "adj_close": "__ADJ_CLOSE_IGNORED__",
}


def normalize_ohlcv(frame: pd.DataFrame) -> pd.DataFrame:
    """Coerce a provider frame to the canonical ``Date,Open,High,Low,Close,Volume`` schema.

    Handles: unnamed multi-index columns, mixed-case names (``open``/``Open``),
    ``Datetime`` column vs. index, and drops ``Adj Close`` (price treatment is
    decided upstream by ``auto_adjust`` — mixing an adjusted close with raw
    OHLC columns would corrupt the data).

    Raises:
        ValueError: if any canonical column cannot be located.
    """
    df = frame.copy()

    # Flatten multi-level columns produced by certain yfinance versions.
    if isinstance(df.columns, pd.MultiIndex):
        df.columns = [
            col[0] if isinstance(col, tuple) else col for col in df.columns.to_flat_index()
        ]

    # Reset index if the dates live in the index rather than a column.
    date_names = {"date", "datetime", "index"}
    if "Date" not in {str(c) for c in df.columns} and df.index.name and str(df.index.name).lower() in date_names:
        df = df.reset_index()

    df.columns = [str(c).strip() for c in df.columns]
    mapped: dict[str, str] = {}
    for col in df.columns:
        key = col.lower()
        if key in _COLUMN_ALIASES:
            alias = _COLUMN_ALIASES[key]
            if alias != "__ADJ_CLOSE_IGNORED__":
                mapped[col] = alias
    df = df.rename(columns=mapped)

    missing = [c for c in CANONICAL_COLUMNS if c not in df.columns]
    if missing:
        raise ValueError(f"missing canonical columns after normalization: {missing}")

    df = df.loc[:, list(CANONICAL_COLUMNS)]
    df["Date"] = pd.to_datetime(df["Date"], errors="coerce", utc=True).dt.tz_localize(None)
    return df


class YahooFinanceProvider(MarketDataProvider):
    """Downloads daily history from Yahoo Finance via the ``yfinance`` package."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    @property
    def name(self) -> str:
        return "yfinance"

    def download(self, symbol: str, start_date: str, end_date: str) -> DownloadResult:
        """Fetch one symbol; never raises — failures come back as ``error``."""
        # Import lazily so unit tests (and offline runs) don't pay the cost and
        # so a missing yfinance install only breaks actual downloading.
        import yfinance as yf

        try:
            raw = yf.download(
                tickers=symbol,
                start=start_date,
                end=end_date or None,
                interval="1d",
                auto_adjust=self._settings.price_mode_is_adjusted,
                actions=False,
                progress=False,
                threads=False,
                multi_level_index=False,
                timeout=self._settings.request_timeout,
            )
        except Exception as exc:  # network/parse errors from yfinance
            logger.debug("yfinance raised for %s: %r", symbol, exc)
            return DownloadResult(frame=None, error=f"{type(exc).__name__}: {exc}", price_mode=self._settings.price_mode)

        if raw is None or raw.empty:
            return DownloadResult(
                frame=None,
                error="no data returned (delisted, invalid symbol, or date range with no trading days)",
                price_mode=self._settings.price_mode,
            )

        try:
            frame = normalize_ohlcv(raw)
        except ValueError as exc:
            return DownloadResult(frame=None, error=f"schema normalization failed: {exc}", price_mode=self._settings.price_mode)

        if frame["Date"].isna().all():
            return DownloadResult(frame=None, error="all dates failed to parse", price_mode=self._settings.price_mode)

        return DownloadResult(frame=frame, price_mode=self._settings.price_mode)
