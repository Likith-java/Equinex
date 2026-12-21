"""Provider registry.

Add a new vendor by subclassing :class:`MarketDataProvider` and registering
its factory here; the download manager selects a provider by name.
"""

from __future__ import annotations

from typing import Callable

from config.config import Settings
from data.providers.base import DownloadResult, MarketDataProvider
from data.providers.yfinance_provider import YahooFinanceProvider

__all__ = ["DownloadResult", "MarketDataProvider", "YahooFinanceProvider", "create_provider"]

ProviderFactory = Callable[[Settings], MarketDataProvider]

_REGISTRY: dict[str, ProviderFactory] = {
    "yfinance": YahooFinanceProvider,
}


def create_provider(name: str, settings: Settings) -> MarketDataProvider:
    """Instantiate a registered provider by name.

    Raises:
        KeyError: if ``name`` is not registered.
    """
    try:
        factory = _REGISTRY[name]
    except KeyError as exc:
        raise KeyError(f"unknown data provider {name!r}; known providers: {sorted(_REGISTRY)}") from exc
    return factory(settings)
