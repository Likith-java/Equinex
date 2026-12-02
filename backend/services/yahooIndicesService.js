const CACHE_TTL_MS = 45_000;
const SYMBOLS = [
  { name: "NIFTY 50", symbol: "^NSEI", exchange: "NSE", description: "NIFTY 50 index" },
  { name: "SENSEX", symbol: "^BSESN", exchange: "BSE", description: "BSE SENSEX index" },
  { name: "BANK NIFTY", symbol: "^NSEBANK", exchange: "NSE", description: "NIFTY Bank index" },
];

let cachedIndices = null;
let cacheExpiresAt = 0;
let pendingRequest = null;

const toNumber = (value) => {
  const parsed = Number(value);
  return value !== null && value !== undefined && value !== "" && Number.isFinite(parsed) ? parsed : null;
};

function unavailableIndex({ name, exchange, description }, reason) {
  return {
    name, value: null, change: null, changePercent: null, prevClose: null,
    description, trend: [], asOf: null, timestamp: null, exchange,
    available: false, status: "unavailable", source: "Yahoo Finance",
    unavailableReason: reason,
  };
}

async function fetchIndex(config) {
  const symbol = encodeURIComponent(config.symbol);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1d&range=1d`;
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; EquinexMarketData/1.0)", Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Yahoo Finance returned HTTP ${response.status}.`);
    const payload = await response.json();
    const result = payload?.chart?.result?.[0];
    if (payload?.chart?.error || !result?.meta) throw new Error(payload?.chart?.error?.description || "Yahoo Finance returned no quote data.");

    const value = toNumber(result.meta.regularMarketPrice);
    const prevClose = toNumber(result.meta.chartPreviousClose);
    if (value === null || prevClose === null || prevClose === 0) throw new Error("Yahoo Finance returned incomplete index prices.");
    const change = value - prevClose;
    const marketTime = toNumber(result.meta.regularMarketTime);
    const asOf = marketTime === null ? null : new Date(marketTime * 1000).toISOString();
    const closes = result.indicators?.quote?.[0]?.close || [];
    const trend = closes.map(toNumber).filter((point) => point !== null);

    return {
      name: config.name, value, change, changePercent: (change / prevClose) * 100,
      prevClose, description: config.description, trend, asOf, timestamp: asOf,
      exchange: config.exchange, available: true, status: "available", source: "Yahoo Finance",
      unavailableReason: null,
    };
  } catch (error) {
    console.warn(`[YahooIndices] ${config.name} unavailable: ${error.message}`);
    return unavailableIndex(config, "Index quote is temporarily unavailable from Yahoo Finance.");
  }
}

export async function getYahooIndices() {
  const now = Date.now();
  if (cachedIndices && now < cacheExpiresAt) return cachedIndices;
  if (pendingRequest) return pendingRequest;

  pendingRequest = Promise.all(SYMBOLS.map(fetchIndex));
  try {
    cachedIndices = await pendingRequest;
    cacheExpiresAt = Date.now() + CACHE_TTL_MS;
    return cachedIndices;
  } finally {
    pendingRequest = null;
  }
}
