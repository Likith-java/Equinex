"""Data-provider abstraction.

The acquisition layer talks only to :class:`MarketDataProvider`.  Swapping
yfinance for an alternate vendor (or an internal database) requires adding a
new provider class — the download manager, validation and reporting code stay
unchanged.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass

import pandas as pd


@dataclass(frozen=True)
class DownloadResult:
    """Outcome of a single provider request.

    ``frame`` holds the provider's *raw* schema (column names are NOT yet the
    canonical ``Date/Open/High/Low/Close/Volume`` contract — normalization is
    the provider's responsibility before returning, so the download manager
    always receives the canonical schema or ``None``).

    Attributes:
        frame: canonical-schema OHLCV frame, or ``None`` on failure.
        error: human-readable failure reason when ``frame`` is ``None``.
        price_mode: price treatment actually returned by the provider, so the
            caller can verify it matches the configured mode.
    """

    frame: pd.DataFrame | None
    error: str | None = None
    price_mode: str = "adjusted"

    @property
    def ok(self) -> bool:
        return self.frame is not None and self.error is None


class MarketDataProvider(ABC):
    """Abstract historical-market-data source."""

    @property
    @abstractmethod
    def name(self) -> str:
        """Short identifier recorded in dataset metadata, e.g. ``yfinance``."""

    @abstractmethod
    def download(self, symbol: str, start_date: str, end_date: str) -> DownloadResult:
        """Fetch daily OHLCV for ``symbol`` between ``start_date`` and ``end_date``.

        Args:
            symbol: provider-native ticker (e.g. ``RELIANCE.NS``).
            start_date: inclusive ISO date (``YYYY-MM-DD``).
            end_date: exclusive ISO date (``YYYY-MM-DD``); empty string means
                "most recent data available".

        Returns:
            A :class:`DownloadResult` whose frame, when successful, already
            uses the canonical ``Date/Open/High/Low/Close/Volume`` schema with
            ``Date`` as a sorted, timezone-naive ``datetime64`` column.

        Implementations must not raise for expected failures (missing ticker,
            empty response, HTTP error); they return ``DownloadResult(error=...)``.
        Network-level retries are handled by the download manager, not here.
        """
        raise NotImplementedError
