const API_BASE = (import.meta.env?.VITE_API_BASE_URL || "http://localhost:5000").replace(/\/$/, "");
const MARKET_API = `${API_BASE}/api/market`;
export const PRIMARY_MARKET_INDEX_NAMES = Object.freeze(["NIFTY 50", "SENSEX", "BANK NIFTY"]);

async function request(path, options = {}) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(`${MARKET_API}${path}`, { ...options, signal: controller.signal });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.message || `Market data request failed (${response.status}).`);
    return payload;
  } catch (error) {
    if (error.name === "AbortError") throw new Error("The market data request timed out. Please retry.");
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

export const getMarketStatus = () => request("/status");
export const getStocks = () => request("/stocks");
export const searchStocks = (query) => request(`/stocks/search?q=${encodeURIComponent(query)}`);
export async function getQuotes(instrumentKeys) {
  const keys = [...new Set((instrumentKeys || []).filter(Boolean))];
  const batches = [];
  for (let i = 0; i < keys.length; i += 100) {
    batches.push(request("/quotes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ instrumentKeys: keys.slice(i, i + 100) }) }));
  }
  return (await Promise.all(batches)).flat();
}
export const getStock = (symbol) => request(`/stocks/${encodeURIComponent(String(symbol || "").trim().toUpperCase())}`);
export const getStockHistory = (symbol, period = "1D", instrumentKey = "") => {
  const params = new URLSearchParams({ period });
  if (instrumentKey) params.set("instrumentKey", instrumentKey);
  return request(`/stocks/${encodeURIComponent(String(symbol || "").trim().toUpperCase())}/history?${params}`);
};

export async function getAnalysis() {
  return null;
}

export async function getIndices() {
  const payload = await request("/indices");
  return Array.isArray(payload.data) ? payload.data : [];
}

function emptyIndex(name) {
  return { name, value: null, change: null, changePercent: null, prevClose: null, description: null, trend: [], asOf: null, available: false };
}

export async function getLiveIndices() {
  try {
    const payload = await request("/indices");
    const byName = new Map((payload.data || []).map((index) => [String(index.name).toUpperCase(), index]));
    const indices = PRIMARY_MARKET_INDEX_NAMES.map((name) => ({ ...emptyIndex(name), ...(byName.get(name) || {}) }));
    const available = indices.some((index) => Number.isFinite(index.value));
    return { indices, updatedAt: payload.updatedAt || null, timestampSource: "source", unavailableReason: available ? null : "unavailable" };
  } catch {
    return { indices: PRIMARY_MARKET_INDEX_NAMES.map(emptyIndex), updatedAt: null, timestampSource: null, unavailableReason: "unavailable" };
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
  return [];
}

export async function getNews() {
  return [];
}
