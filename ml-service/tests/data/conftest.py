"""Shared fixtures: synthetic OHLCV frames and a fake provider.

Everything here is offline — no network access in the test suite.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd
import pytest

# Make ``config`` / ``data`` importable regardless of pytest invocation dir.
_PROJECT_ROOT = Path(__file__).resolve().parents[2]
if str(_PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(_PROJECT_ROOT))

from config.config import Settings  # noqa: E402
from data.providers.base import DownloadResult, MarketDataProvider  # noqa: E402


def make_frame(
    n: int = 100,
    start: str = "2020-01-01",
    price: float = 100.0,
    symbol_seed: float = 0.0,
) -> pd.DataFrame:
    """Build a valid canonical OHLCV frame of ``n`` business days."""
    dates = pd.bdate_range(start=start, periods=n)
    base = price + symbol_seed
    open_ = [base + 0.001 * i for i in range(n)]
    close = [o + 1.0 for o in open_]
    high = [max(o, c) + 2.0 for o, c in zip(open_, close)]
    low = [min(o, c) - 2.0 for o, c in zip(open_, close)]
    return pd.DataFrame(
        {
            "Date": dates,
            "Open": open_,
            "High": high,
            "Low": low,
            "Close": close,
            "Volume": [1000 + i for i in range(n)],
        }
    )


class FakeProvider(MarketDataProvider):
    """Deterministic in-memory provider for download-manager tests.

    ``fail_symbols`` simulates permanently broken tickers; ``flaky_counts``
    fails the first N attempts of a symbol to exercise retry logic.
    """

    def __init__(
        self,
        frames: dict[str, pd.DataFrame] | None = None,
        fail_symbols: set[str] | None = None,
        flaky_counts: dict[str, int] | None = None,
        rows: int = 100,
    ) -> None:
        self.frames = frames or {}
        self.fail_symbols = fail_symbols or set()
        self.flaky_counts = dict(flaky_counts or {})
        self.rows = rows
        self.calls: list[str] = []

    @property
    def name(self) -> str:
        return "fake"

    def download(self, symbol: str, start_date: str, end_date: str) -> DownloadResult:
        del start_date, end_date
        self.calls.append(symbol)
        if symbol in self.fail_symbols:
            return DownloadResult(frame=None, error="simulated permanent failure")
        if self.flaky_counts.get(symbol, 0) > 0:
            self.flaky_counts[symbol] -= 1
            return DownloadResult(frame=None, error="simulated transient failure")
        if symbol in self.frames:
            return DownloadResult(frame=self.frames[symbol].copy())
        return DownloadResult(frame=make_frame(n=self.rows, symbol_seed=len(symbol)))


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    """Settings pointed at a temp directory so tests never touch real data."""
    return Settings(
        data_start_date="2015-01-01",
        min_required_rows=10,
        max_retries=2,
        retry_delay=0.0,
        universe_path=tmp_path / "stock_universe.csv",
        raw_dir=tmp_path / "raw",
        processed_dir=tmp_path / "processed",
        report_dir=tmp_path / "reports",
        log_level="WARNING",
    )


@pytest.fixture
def universe_csv(tmp_path: Path) -> Path:
    path = tmp_path / "stock_universe.csv"
    path.write_text(
        "symbol,company_name,exchange\n"
        "ALPHA.NS,Alpha Corp,NSE\n"
        "BETA.NS,Beta Corp,NSE\n"
        "GAMMA.NS,Gamma Corp,NSE\n",
        encoding="utf-8",
    )
    return path
