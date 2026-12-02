import { marketCache } from "./marketCache.js";
import { MARKET_INDEX_NAMES, normalizeHistoricalData, normalizeIndices, normalizeStock as normalizeIndianStock } from "./marketDataNormalizer.js";

const baseUrl = () => (process.env.INDIANAPI_BASE_URL || "https://stock.indianapi.in").replace(/\/$/, "");
const indicesBaseUrl = () => (process.env.INDIANAPI_INDICES_BASE_URL || "https://dev.indianapi.in").replace(/\/$/, "");
const apiKey = () => process.env.INDIANAPI_KEY?.trim();
const refreshMs = () => Math.max(15_000, Number(process.env.MARKET_DATA_REFRESH_INTERVAL) || 60_000);
const debugEnabled = () => process.env.INDIANAPI_DEBUG === "true";
const POPULAR = ["RELIANCE", "TCS", "INFY", "HDFCBANK", "ICICIBANK", "SBIN", "BHARTIARTL", "ITC", "TATAMOTORS", "TATASTEEL", "WIPRO", "HINDUNILVR", "LT", "BAJFINANCE", "MARUTI"];
const COMPANIES = { RELIANCE:"Reliance Industries", TCS:"Tata Consultancy Services", INFY:"Infosys", HDFCBANK:"HDFC Bank", ICICIBANK:"ICICI Bank", SBIN:"State Bank of India", BHARTIARTL:"Bharti Airtel", ITC:"ITC", TATAMOTORS:"Tata Motors", TATASTEEL:"Tata Steel", WIPRO:"Wipro", HINDUNILVR:"Hindustan Unilever", LT:"Larsen & Toubro", BAJFINANCE:"Bajaj Finance", MARUTI:"Maruti Suzuki" };

export class MarketDataError extends Error {
  constructor(message, status = 502, code = "MARKET_DATA_UNAVAILABLE") { super(message); this.status = status; this.code = code; }
}
const symbolOf = (value) => String(value || "").trim().toUpperCase().replace(/\.(NS|BO)$/i, "");
function recordCount(body) {
  if (Array.isArray(body)) return body.length;
  for (const value of Object.values(body || {})) {
    if (Array.isArray(value)) return value.length;
    if (value && typeof value === "object") {
      for (const nested of Object.values(value)) if (Array.isArray(nested)) return nested.length;
    }
  }
  return 0;
}
async function request(path, ttl = refreshMs(), host = baseUrl(), { logRawResponse = false } = {}) {
  if (!apiKey()) throw new MarketDataError("Market data API is not configured.", 503, "INDIANAPI_NOT_CONFIGURED");
  const cacheKey = `${host}${path}`;
  if (debugEnabled() && marketCache.hasFresh(cacheKey)) console.info(`[MarketData] ${path.split("?")[0]} durationMs=0 status=CACHE_HIT cacheUsed=true records=${recordCount(marketCache.readFresh(cacheKey))}`);
  return marketCache.getOrLoad(cacheKey, ttl, async () => {
    const startedAt = Date.now();
    let response;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        response = await fetch(`${host}${path}`, { headers: { "X-Api-Key": apiKey(), Accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
      } catch (error) {
        if (attempt === 0) continue;
        if (debugEnabled()) console.info(`[MarketData] ${path.split("?")[0]} durationMs=${Date.now() - startedAt} status=NETWORK_ERROR cacheUsed=false records=0 structure=unavailable`);
        throw new MarketDataError("Market data is temporarily unavailable.", 502, "INDIANAPI_NETWORK_ERROR");
      }
      if ((response.status === 429 || response.status >= 500) && attempt === 0) { await new Promise((resolve) => setTimeout(resolve, 300)); continue; }
      break;
    }
    let rawText = "";
    try {
      rawText = await response.text();
    } catch {
      rawText = "<unavailable>";
    }
    const responseJson = rawText && rawText !== "<unavailable>" ? (() => { try { return JSON.parse(rawText); } catch { return null; } })() : null;
    console.info(`[IndianAPI] GET ${path} HTTP ${response.status} duration=${Date.now() - startedAt}ms raw: ${rawText.slice(0, 300)}`);

    if (!response.ok) {
      if (debugEnabled()) console.info(`[MarketData] ${path.split("?")[0]} durationMs=${Date.now() - startedAt} status=${response.status} cacheUsed=false records=0 structure=upstream-error`);
      const error = response.status === 401 || response.status === 403
        ? new MarketDataError("Market data API credentials were rejected.", 502, "INDIANAPI_AUTH_ERROR")
        : response.status === 429
          ? new MarketDataError("Market data refresh limit reached. Please try again shortly.", 429, "INDIANAPI_RATE_LIMIT")
          : response.status === 404
            ? new MarketDataError("This market data endpoint is not available on the configured IndianAPI plan.", 503, "INDIANAPI_ENDPOINT_UNAVAILABLE")
            : new MarketDataError("Market data is temporarily unavailable.", 502, "INDIANAPI_UPSTREAM_ERROR");
      if (path === "/trending") { error.upstreamStatus = response.status; error.responseJson = responseJson; }
      throw error;
    }
    let body = responseJson;
    if (!body) {
      try { body = JSON.parse(rawText); } catch {
        console.error(`[IndianAPI] Invalid JSON for ${path}: ${rawText.slice(0, 200)}`);
        throw new MarketDataError("Market data provider returned an invalid response.", 502, "INDIANAPI_INVALID_RESPONSE");
      }
    }
    if (!body || typeof body !== "object") throw new MarketDataError("Market data provider returned an invalid response.", 502, "INDIANAPI_INVALID_RESPONSE");
    if (body.error) {
      if (debugEnabled()) console.info(`[MarketData] ${path.split("?")[0]} durationMs=${Date.now() - startedAt} status=${response.status} cacheUsed=false records=0 structure=provider-error`);
      const error = String(body.error).toLowerCase().includes("endpoint not allowed")
        ? new MarketDataError("The configured IndianAPI host or plan does not allow /indices. Use a plan-enabled host such as dev.indianapi.in, analyst.indianapi.in, or pro.indianapi.in.", 503, "INDIANAPI_ENDPOINT_UNAVAILABLE")
        : /quota|rate.?limit|monthly limit|credits/i.test(String(body.error))
          ? new MarketDataError("IndianAPI quota or rate limit reached. Check the plan usage dashboard.", 429, "INDIANAPI_RATE_LIMIT")
          : /api.?key|unauthori[sz]ed|invalid key/i.test(String(body.error))
            ? new MarketDataError("IndianAPI rejected the configured API key.", 502, "INDIANAPI_AUTH_ERROR")
            : new MarketDataError(body.error === "Stock not found" ? "No market data available for this symbol." : "Market data provider rejected the request.", 404, "INDIANAPI_NO_DATA");
      if (path === "/trending") { error.upstreamStatus = response.status; error.responseJson = body; }
      throw error;
    }
    if (debugEnabled()) console.info(`[MarketData] ${path.split("?")[0]} durationMs=${Date.now() - startedAt} status=${response.status} cacheUsed=false records=${recordCount(body)} structure=${Array.isArray(body) ? "array" : Object.keys(body).slice(0, 8).join(",")}`);
    return body;
  });
}

const normalizeStock = (raw, requested) => normalizeIndianStock(raw, requested, COMPANIES);
const stockPath = (symbol) => `/stock?name=${encodeURIComponent(COMPANIES[symbol] || symbol)}`;
export async function getStockQuote(value) {
  const symbol = symbolOf(value);
  if (!/^[A-Z0-9&-]{1,25}$/.test(symbol)) {
    throw new MarketDataError("Enter a valid NSE stock symbol.", 400, "INVALID_SYMBOL");
  }
  const lookupName = COMPANIES[symbol] || symbol;
  console.info(`[IndianAPI] Fetching quote for symbol: ${symbol} (query: "${lookupName}")`);
  const raw = await request(stockPath(symbol));
  const quote = normalizeStock(raw, symbol);
  if (!quote || quote.price === null) {
    console.warn(`[IndianAPI] No price returned for symbol "${symbol}" (raw: ${JSON.stringify(raw).slice(0, 200)})`);
    throw new MarketDataError("No market data available for this symbol.", 404, "QUOTE_UNAVAILABLE");
  }
  return quote;
}
export async function getPopularStocks() { return getMostActive(); }
export async function searchInstruments(query) {
  const q = String(query || "").trim().toLowerCase(); if (!q) return [];
  const known = POPULAR.filter((symbol) => symbol.toLowerCase().includes(q) || COMPANIES[symbol].toLowerCase().includes(q));
  if (known.length) return Promise.all(known.slice(0, 8).map(async (symbol) => { try { return await getStockQuote(symbol); } catch { return { symbol, company: COMPANIES[symbol], exchange: "NSE", instrumentKey: `NSE_EQ|${symbol}`, price: null, changePercent: null }; } }));
  try {
    const raw = await request(`/stock?name=${encodeURIComponent(String(query).trim())}`);
    const stock = normalizeStock(raw, symbolOf(query));
    return stock && stock.price !== null ? [stock] : [];
  } catch (error) { if (error.status === 429 || error.code === "INDIANAPI_NOT_CONFIGURED") throw error; return []; }
}
export async function getInstrumentQuotes(keys) {
  if (!Array.isArray(keys) || !keys.length || keys.length > 100) {
    throw new MarketDataError("Provide between 1 and 100 stock identifiers.", 400, "INVALID_SYMBOLS");
  }
  console.info(`[IndianAPI] Fetching quotes for ${keys.length} holdings: ${keys.join(", ")}`);
  const quotes = [];
  for (const key of keys) {
    try {
      const symbol = symbolOf(String(key).split("|").at(-1));
      const quote = await getStockQuote(symbol);
      if (quote) quotes.push({ ...quote, instrumentKey: key });
    } catch (err) {
      console.warn(`[IndianAPI] Quote failed for holding key "${key}": ${err.message}`);
    }
  }
  return quotes;
}
export async function resolveInstrument(symbol, explicitKey = "") {
  const normalized = symbolOf(symbol || String(explicitKey).split("|").at(-1));
  if (!/^[A-Z0-9&-]{1,25}$/.test(normalized)) throw new MarketDataError("Choose a valid NSE stock.", 400, "INVALID_SYMBOL");
  const key = explicitKey || `NSE_EQ|${normalized}`;
  return { instrument_key: key, trading_symbol: normalized, name: COMPANIES[normalized] || normalized, exchange: "NSE" };
}
function unavailableIndices(reason) { return MARKET_INDEX_NAMES.map((name) => ({ name, value: null, price: null, prevClose: null, change: null, changePercent: null, high: null, low: null, asOf: null, timestamp: null, exchange: name === "SENSEX" ? "BSE" : "NSE", available: false, status: "unavailable", dataStatus: "unavailable", source: "IndianAPI", unavailableReason: reason })); }
export async function getMarketIndices() {
  try {
    const payload = await request("/indices?index_type=POPULAR", refreshMs(), indicesBaseUrl(), { logRawResponse: true });
    const rows = Array.isArray(payload.indices) ? payload.indices : Array.isArray(payload) ? payload : [];
    return normalizeIndices(rows);
  } catch (error) {
    if (error.code === "INDIANAPI_NOT_CONFIGURED") return unavailableIndices("Market data API is not configured.");
    if (["INDIANAPI_ENDPOINT_UNAVAILABLE", "INDIANAPI_AUTH_ERROR", "INDIANAPI_RATE_LIMIT"].includes(error.code)) return unavailableIndices(error.message);
    throw error;
  }
}
export async function getHistoricalCandles(symbol, period = "1Y") {
  const normalized = symbolOf(symbol); const periods = { "1M":"1m", "6M":"6m", "1Y":"1yr" };
  const apiPeriod = periods[String(period).toUpperCase()];
  if (!apiPeriod) return { symbol: normalized, period, labels: [], data: [], ohlc: [], unavailableReason: "IndianAPI does not document this history range." };
  const payload = await request(`/historical_data?stock_name=${encodeURIComponent(normalized)}&period=${apiPeriod}&filter=price`, 15 * 60_000);
  const points = normalizeHistoricalData(payload);
  return { symbol: normalized, period, points, labels: points.map((item) => item.date), data: points.map((item) => item.price), ohlc: [], source: "IndianAPI", dataStatus: "delayed", unavailableReason: points.length ? "Price history is available; OHLC candles are not documented." : "No market data available for this symbol." };
}
export async function getMovers() {
  try {
    const data = await request("/trending", 60_000);
    const stocks = data?.trending_stocks || {};
    const valid = (items) => (Array.isArray(items) ? items : []).map((item) => normalizeStock(item, item?.ticker_id)).filter((item) => item && item.symbol && (item.price !== null || item.changePercent !== null));
    return { gainers: valid(stocks.top_gainers), losers: valid(stocks.top_losers) };
  } catch (error) {
    console.warn(`[IndianAPI] GET /trending failed: ${error.message}. Returning empty movers.`);
    return { gainers: [], losers: [] };
  }
}
export async function getMostActive() {
  try {
    const data = await request("/NSE_most_active", 60_000, baseUrl(), { logRawResponse: true });
    const rows = Array.isArray(data) ? data : [];
    return rows.map((item) => normalizeStock(item, item?.ticker)).filter((item) => item && item.symbol);
  } catch (error) {
    console.warn(`[IndianAPI] GET /NSE_most_active failed: ${error.message}. Returning empty most active.`);
    return [];
  }
}
export function getMarketStatus() { return { provider: "IndianAPI", configured: Boolean(apiKey()), connected: false, dataStatus: "last-available", message: apiKey() ? "IndianAPI is configured. Quotes are cached and may be delayed." : "Market data API is not configured." }; }
