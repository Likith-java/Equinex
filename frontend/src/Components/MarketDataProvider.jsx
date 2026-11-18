import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import MarketDataContext from "../contexts/MarketDataContext.js";
import { getLiveIndices, PRIMARY_MARKET_INDEX_NAMES } from "../services/marketApi";

function createEmptyIndex(name) {
  return {
    name,
    value: null,
    change: null,
    changePercent: null,
    prevClose: null,
    description: null,
    trend: [],
    asOf: null,
  };
}

function createInitialMarketData() {
  return {
    indices: PRIMARY_MARKET_INDEX_NAMES.map(createEmptyIndex),
    updatedAt: null,
    timestampSource: null,
    unavailableReason: null,
  };
}

export function MarketDataProvider({ children }) {
  const { pathname } = useLocation();
  const shouldLoadMarketData = ["/", "/login"].includes(pathname);
  const [marketData, setMarketData] = useState(createInitialMarketData);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedIndexName, setSelectedIndexName] = useState(PRIMARY_MARKET_INDEX_NAMES[0]);
  const [marketOverviewRequested, setMarketOverviewRequested] = useState(false);

  useEffect(() => {
    if (!shouldLoadMarketData) return undefined;

    let active = true;
    let inFlight = false;

    const refresh = async () => {
      if (inFlight) return;
      inFlight = true;

      try {
        const nextMarketData = await getLiveIndices();
        if (!active) return;
        setMarketData(nextMarketData);
        setError(nextMarketData.unavailableReason ? "Market data is currently unavailable." : null);
      } catch (loadError) {
        console.error("Could not load market indices:", loadError);
        if (active) setError("Market data could not be loaded.");
      } finally {
        inFlight = false;
        if (active) setLoading(false);
      }
    };

    refresh();
    const interval = window.setInterval(refresh, 30000);

    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [shouldLoadMarketData]);

  const selectIndex = useCallback((name) => {
    if (typeof name === "string" && name.trim()) setSelectedIndexName(name.trim());
  }, []);
  const requestMarketOverview = useCallback(() => setMarketOverviewRequested(true), []);
  const clearMarketOverviewRequest = useCallback(() => setMarketOverviewRequested(false), []);
  const selectedIndex = useMemo(
    () =>
      marketData.indices.find(
        (index) => index.name.toUpperCase() === selectedIndexName.toUpperCase()
      ) ?? marketData.indices[0] ?? null,
    [marketData.indices, selectedIndexName]
  );
  const value = useMemo(
    () => ({
      indices: marketData.indices,
      updatedAt: marketData.updatedAt,
      loading,
      error,
      selectedIndexName,
      selectedIndex,
      selectIndex,
      marketOverviewRequested,
      requestMarketOverview,
      clearMarketOverviewRequest,
    }),
    [
      marketData.indices,
      marketData.updatedAt,
      loading,
      error,
      selectedIndexName,
      selectedIndex,
      selectIndex,
      marketOverviewRequested,
      requestMarketOverview,
      clearMarketOverviewRequest,
    ]
  );

  return <MarketDataContext.Provider value={value}>{children}</MarketDataContext.Provider>;
}
