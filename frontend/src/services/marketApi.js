const API_BASE = (import.meta.env?.VITE_API_BASE_URL || "").replace(/\/$/, "");
const MARKET_API = `${API_BASE}/api/market`;
const STOCK_API = `${API_BASE}/api/stocks`;
const ANALYSIS_API = `${API_BASE}/api/analysis`;
const UPSTOX_MARKET_API = `${API_BASE}/api/upstox/market`;
export const PRIMARY_MARKET_INDEX_NAMES = Object.freeze(["NIFTY 50", "SENSEX", "BANK NIFTY"]);

async function request(path, options = {}, baseUrl = MARKET_API) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(`${baseUrl}${path}`, { ...options, signal: controller.signal });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(payload.error || payload.message || `Market data request failed (${response.status}).`);
      error.status = response.status;
      error.code = payload.code;
      throw error;
    }
    return payload;
  } catch (error) {
    if (error.name === "AbortError") throw new Error("The market data request timed out. Please retry.", { cause: error });
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

const dataOf = (payload) => payload?.success === true ? payload.data : payload;
const stockRequest = async (path) => {
  const payload = await request(path, {}, STOCK_API);
  return dataOf(payload);
};
export const getMarketStatus = async () => dataOf(await request("/status"));
export const getStocks = async () => stockRequest("/popular");
export const getMovers = async () => dataOf(await request("/movers"));
export const searchStocks = async (query) => stockRequest(`/search?q=${encodeURIComponent(query)}`);
export const getUpstoxStocks = async () => dataOf(await request("/stocks", {}, UPSTOX_MARKET_API));
export const searchUpstoxStocks = async (query) => dataOf(await request(`/search?q=${encodeURIComponent(query)}`, {}, UPSTOX_MARKET_API));
export async function getQuotes(instrumentKeys) {
  const keys = [...new Set((instrumentKeys || []).filter(Boolean))];
  const batches = [];
  for (let i = 0; i < keys.length; i += 100) {
    batches.push(request("/quotes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ instrumentKeys: keys.slice(i, i + 100) }) }).then(dataOf));
  }
  return (await Promise.all(batches)).flat();
}
export const getStock = async (symbol, instrumentKey = "") => {
  const params = new URLSearchParams();
  if (instrumentKey) params.set("instrumentKey", instrumentKey);
  const query = params.size ? `?${params}` : "";
  return stockRequest(`/quote/${encodeURIComponent(String(symbol || "").trim().toUpperCase())}${query}`);
};
export const getStockHistory = (symbol, period = "1D", instrumentKey = "") => {
  const params = new URLSearchParams({ period });
  if (instrumentKey) params.set("instrumentKey", instrumentKey);
  return stockRequest(`/history/${encodeURIComponent(String(symbol || "").trim().toUpperCase())}?${params}`);
};

// Tickers available in the ML dataset. The autocomplete and "Try:" chips use
// this instead of live-market stocks so every suggestion can be analysed.
export async function getAnalysisSymbols() {
  const payload = await request("/symbols", {}, ANALYSIS_API);
  return dataOf(payload);
}

// Calls the Equinex backend adapter, which forwards to the private ML service.
// The browser never talks to the FastAPI service directly.
export async function getAnalysis(symbol) {
  const payload = await request("", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ symbol: String(symbol || "").trim().toUpperCase() }),
  }, ANALYSIS_API);
  return dataOf(payload);
}

export async function getIndices() {
  const payload = await request("/api/indices", {}, API_BASE);
  const data = dataOf(payload);
  return Array.isArray(data) ? data : [];
}

function emptyIndex(name) {
  return { name, value: null, change: null, changePercent: null, prevClose: null, description: null, trend: [], asOf: null, available: false };
}

function normalizeTimestamp(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function normalizeLiveIndices(input) {
  const rawList = Array.isArray(input)
    ? input
    : input?.success === true && Array.isArray(input?.data)
    ? input.data
    : [];

  const numeric = (value) => {
    if (value === null || value === undefined || value === "") return null;
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    if (typeof value === "string") {
      const cleaned = value.replace(/[₹$,\s%]/g, "").trim();
      if (!cleaned) return null;
      const parsed = parseFloat(cleaned);
      return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
  };

  const byName = new Map();
  for (const item of rawList) {
    const name = String(item?.name || item?.symbol || "").trim();
    if (name) byName.set(name.toUpperCase(), item);
  }

  const result = [];
  const processedNames = new Set();

  for (const name of PRIMARY_MARKET_INDEX_NAMES) {
    processedNames.add(name.toUpperCase());
    const row = byName.get(name.toUpperCase()) || {};
    const value = numeric(row.value ?? row.price);
    let change = numeric(row.change ?? row.netChange ?? row.net_change);
    let changePercent = numeric(row.changePercent ?? row.percentChange ?? row.percent_change);
    let prevClose = numeric(row.prevClose ?? row.prev_close ?? row.previousClose);

    if (value !== null && prevClose !== null) {
      if (change === null) change = value - prevClose;
      if (changePercent === null && prevClose > 0) changePercent = ((value - prevClose) / prevClose) * 100;
    } else if (value !== null && change !== null) {
      if (prevClose === null) prevClose = value - change;
      if (changePercent === null && prevClose > 0) changePercent = (change / prevClose) * 100;
    }

    const asOf = normalizeTimestamp(row.asOf ?? row.lastUpdated);
    const trend = Array.isArray(row.trend) ? row.trend.map(numeric).filter(Number.isFinite) : [];

    result.push({
      ...emptyIndex(name),
      ...row,
      name,
      value,
      change,
      netChange: change,
      changePercent,
      percentChange: changePercent,
      prevClose,
      asOf,
      trend,
      available: value !== null,
    });
  }

  for (const [upperName, row] of byName.entries()) {
    if (processedNames.has(upperName)) continue;
    const value = numeric(row.value ?? row.price);
    if (value === null) continue;

    let change = numeric(row.change ?? row.netChange ?? row.net_change);
    let changePercent = numeric(row.changePercent ?? row.percentChange ?? row.percent_change);
    let prevClose = numeric(row.prevClose ?? row.prev_close ?? row.previousClose);

    if (value !== null && prevClose !== null) {
      if (change === null) change = value - prevClose;
      if (changePercent === null && prevClose > 0) changePercent = ((value - prevClose) / prevClose) * 100;
    } else if (value !== null && change !== null) {
      if (prevClose === null) prevClose = value - change;
      if (changePercent === null && prevClose > 0) changePercent = (change / prevClose) * 100;
    }

    const name = String(row.name || row.symbol || upperName).trim();
    const asOf = normalizeTimestamp(row.asOf ?? row.lastUpdated);
    const trend = Array.isArray(row.trend) ? row.trend.map(numeric).filter(Number.isFinite) : [];

    result.push({
      ...emptyIndex(name),
      ...row,
      name,
      value,
      change,
      netChange: change,
      changePercent,
      percentChange: changePercent,
      prevClose,
      asOf,
      trend,
      available: true,
    });
  }

  return result;
}

export async function getLiveIndices() {
  try {
    const payload = await request("/api/indices", {}, API_BASE);
    const indices = normalizeLiveIndices(payload);
    const available = indices.some((index) => index.value !== null);
    const unavailableReason = available ? null : indices.find((index) => index.unavailableReason)?.unavailableReason || payload.error || "Index data is currently unavailable.";
    return { indices, updatedAt: payload.timestamp || null, timestampSource: "response", unavailableReason };
  } catch (error) {
    const reason = error.message || "The market data service could not load indices.";
    return { indices: PRIMARY_MARKET_INDEX_NAMES.map((name) => ({ ...emptyIndex(name), unavailableReason: reason })), updatedAt: null, timestampSource: null, unavailableReason: reason };
  }
}

export async function getGlobalMarkets() {
  return [];
}

export async function getIndex(name) {
  const indices = await getIndices();
  return indices.find((index) => String(index.name).toUpperCase() === String(name || "").trim().toUpperCase()) || null;
}

export async function getCalendarEvents() {
  const remote = await request("/", {}, `${API_BASE}/api/events`);
  return Array.isArray(remote) ? remote : [];
}

export async function getNews() {
  const payload = await request("/news");
  const data = dataOf(payload);
  return Array.isArray(data) ? data : [];
}
