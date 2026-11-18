// ---------------------------------------------------------------------------
// Market data layer.
//
// Pages never hold prices themselves - they call the functions below.
//
//  * If VITE_API_BASE_URL is set (e.g. http://localhost:8000/api), every call
//    goes to the backend:
//        GET /stocks                         -> [Stock]
//        GET /stocks/:symbol                 -> Stock
//        GET /stocks/:symbol/history?period= -> { labels: [], data: [], ohlc?: [] }
//        GET /stocks/:symbol/analysis        -> Analysis
//        GET /indices                        -> [Index]
//        GET /market/indices                 -> { success, data: [MarketIndex] }
//        GET /indices/:name                  -> Index
//        GET /events                         -> [CalendarEvent]
//        GET /news                           -> [NewsItem]
//  * If it is not set (or the backend is down) it falls back to the demo
//    data below, which moves a little over time so the UI behaves "live".
//
// Shapes are documented at the bottom of this file for the backend team.
// ---------------------------------------------------------------------------

const API_BASE = (import.meta.env?.VITE_API_BASE_URL || "").replace(/\/$/, "");
export const PRIMARY_MARKET_INDEX_NAMES = Object.freeze(["NIFTY 50", "SENSEX", "BANK NIFTY"]);

async function request(path, { useDemoFallback = true } = {}) {
  if (!API_BASE) return null;
  try {
    const response = await fetch(`${API_BASE}${path}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } catch (error) {
    const fallbackNote = useDemoFallback ? ", using demo data." : ".";
    console.warn(`Equinex: backend call ${path} failed${fallbackNote}`, error);
    return null;
  }
}

// ----- demo data --------------------------------------------------------------

const CATALOG = {
  RELIANCE: {
    company: "Reliance Industries Ltd.", exchange: "NSE", sector: "Energy",
    price: 2985.5, prevClose: 2949.0, open: 2950.0, high: 3010.4, low: 2932.2,
    volume: 9100000, previousVolume: 8200000,
    analysis: { trend: "BUY", confidence: 87, risk: "Medium",
      insight: "Steady upward momentum with strong volume support over recent sessions." },
  },
  TCS: {
    company: "Tata Consultancy Services Ltd.", exchange: "NSE", sector: "IT",
    price: 4153.2, prevClose: 4139.95, open: 4120.0, high: 4180.5, low: 4095.2,
    volume: 2400000, previousVolume: 2100000,
    analysis: { trend: "BUY", confidence: 82, risk: "Low",
      insight: "Low volatility and consistent earnings point to a stable positive trend." },
  },
  INFY: {
    company: "Infosys Ltd.", exchange: "NSE", sector: "IT",
    price: 1465.75, prevClose: 1469.87, open: 1470.0, high: 1482.4, low: 1452.1,
    volume: 4000000, previousVolume: 3800000,
    analysis: { trend: "HOLD", confidence: 74, risk: "Medium",
      insight: "Price is moving sideways; the model sees no clear breakout yet." },
  },
  HDFCBANK: {
    company: "HDFC Bank Ltd.", exchange: "NSE", sector: "Banking",
    price: 1846.75, prevClose: 1799.4, open: 1805.0, high: 1852.3, low: 1798.6,
    volume: 5500000, previousVolume: 5000000,
    analysis: { trend: "BUY", confidence: 79, risk: "Low",
      insight: "Banking sector strength and improving momentum support a positive outlook." },
  },
  TATAPOWER: {
    company: "Tata Power Company Ltd.", exchange: "NSE", sector: "Power",
    price: 412.5, prevClose: 395.95, open: 398.0, high: 415.2, low: 396.5,
    volume: 12400000, previousVolume: 9800000,
    analysis: { trend: "BUY", confidence: 76, risk: "Medium",
      insight: "Strong rally on high volume; watch for short-term profit booking." },
  },
  SBIN: {
    company: "State Bank of India", exchange: "NSE", sector: "Banking",
    price: 928.2, prevClose: 896.3, open: 899.0, high: 931.0, low: 897.5,
    volume: 15200000, previousVolume: 13100000,
    analysis: { trend: "BUY", confidence: 78, risk: "Medium",
      insight: "Breakout above recent resistance with rising participation." },
  },
  WIPRO: {
    company: "Wipro Ltd.", exchange: "NSE", sector: "IT",
    price: 548.4, prevClose: 532.9, open: 534.0, high: 550.1, low: 533.2,
    volume: 6700000, previousVolume: 6100000,
    analysis: { trend: "HOLD", confidence: 71, risk: "Medium",
      insight: "Recovering but still below its medium-term average; wait for confirmation." },
  },
};

const INDEX_CATALOG = {
  "NIFTY 50": { value: 24210.6, prevClose: 24013.7, description: "Tracks 50 major companies listed on the NSE." },
  SENSEX: { value: 81742.83, prevClose: 81222.9, description: "Tracks 30 major companies listed on the BSE." },
  "BANK NIFTY": { value: 52365.2, prevClose: 51890.4, description: "Tracks major banking stocks listed on the NSE." },
};

// Small repeatable "random" generator so charts do not jump on every render.
const seeded = (seedText) => {
  let seed = 0;
  for (const ch of seedText) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
};

// A tiny movement (+/-0.3%) that changes every 10 seconds.
const drift = (symbol) => {
  const bucket = Math.floor(Date.now() / 10000);
  const rand = seeded(`${symbol}${bucket}`);
  return 1 + (rand() - 0.5) * 0.006;
};

const round = (n) => Math.round(n * 100) / 100;

function buildStock(symbol) {
  const base = CATALOG[symbol];
  if (!base) return null;
  const price = round(base.price * drift(symbol));
  const change = price - base.prevClose;
  return {
    symbol,
    name: symbol,
    company: base.company,
    exchange: base.exchange,
    sector: base.sector,
    price,
    prevClose: base.prevClose,
    change: round(change),
    changePercent: round((change / base.prevClose) * 100),
    open: base.open,
    high: Math.max(base.high, price),
    low: Math.min(base.low, price),
    volume: base.volume,
    previousVolume: base.previousVolume,
  };
}

const PERIODS = {
  "1D": ["9:15", "10:00", "11:00", "12:00", "1:00", "2:00", "3:00", "3:30"],
  "1W": ["Mon", "Tue", "Wed", "Thu", "Fri"],
  "1M": ["Week 1", "Week 2", "Week 3", "Week 4"],
  "1Y": ["Jan", "Apr", "Jul", "Oct"],
  "5Y": ["2022", "2023", "2024", "2025", "2026"],
};
const SPREAD = { "1D": 0.012, "1W": 0.03, "1M": 0.07, "1Y": 0.28, "5Y": 0.7 };

function buildSeries(symbol, period, endValue) {
  const labels = PERIODS[period] || PERIODS["1D"];
  const rand = seeded(`${symbol}${period}`);
  const spread = SPREAD[period] || 0.02;
  const data = [];
  for (let i = 0; i < labels.length; i += 1) {
    const progress = (i + 1) / labels.length;
    const target = endValue * (1 - spread * (1 - progress));
    const value = target * (1 + (rand() - 0.5) * spread * 0.35);
    data.push(round(value));
  }
  data[data.length - 1] = round(endValue);
  return { labels, data };
}

const day = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d;
};
const iso = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// Events are placed relative to today so the calendar always has content.
const buildEvents = () => [
  { id: "e1", date: iso(day(1)), symbol: "RELIANCE", company: "Reliance Industries", type: "Earnings", color: "blue",
    detail: "Quarterly results announcement",
    description: "The company is expected to announce its quarterly financial results. Verify the exact date on the exchange website." },
  { id: "e2", date: iso(day(3)), symbol: "INFY", company: "Infosys", type: "Dividend", color: "green",
    detail: "Interim dividend record date",
    description: "A dividend is money a company may distribute to eligible shareholders. Check the amount and dates in official announcements." },
  { id: "e3", date: iso(day(6)), symbol: "TCS", company: "Tata Consultancy Services", type: "Earnings", color: "blue",
    detail: "Quarterly results announcement",
    description: "TCS quarterly financial results announcement." },
  { id: "e4", date: iso(day(10)), symbol: "WIPRO", company: "Wipro", type: "Corporate Action", color: "purple",
    detail: "Board meeting",
    description: "A board meeting where corporate actions may be discussed." },
  { id: "e5", date: iso(day(13)), symbol: "SBIN", company: "State Bank of India", type: "Bonus Issue", color: "orange",
    detail: "Bonus issue discussion",
    description: "In a bonus issue an eligible shareholder may receive additional shares for each share held, subject to company terms." },
  { id: "e6", date: iso(day(17)), symbol: "HDFCBANK", company: "HDFC Bank", type: "Earnings", color: "blue",
    detail: "Quarterly results announcement",
    description: "HDFC Bank quarterly financial results announcement." },
  { id: "e7", date: iso(day(22)), symbol: "TATAPOWER", company: "Tata Power", type: "Stock Split", color: "purple",
    detail: "Stock split record date",
    description: "In a stock split one share becomes several shares and the per-share price adjusts proportionally." },
  { id: "e8", date: iso(day(-4)), symbol: "RELIANCE", company: "Reliance Industries", type: "Dividend", color: "green",
    detail: "Ex-dividend date",
    description: "Shares trade without the right to the latest dividend from this date." },
];

const NEWS = [
  { id: 1, title: "Reliance Industries announces a green energy investment", source: "Economic Times", hoursAgo: 2, symbol: "RELIANCE", category: "Company News", icon: "R", color: "green", top: true,
    summary: "New clean-energy spending can lift long-term sentiment, though large investments may weigh on near-term cash flow." },
  { id: 2, title: "TCS reports strong quarterly business performance", source: "Business Standard", hoursAgo: 4, symbol: "TCS", category: "Company News", icon: "T", color: "blue", top: true,
    summary: "Steady deal wins and earnings tend to support the share price and investor confidence in IT services." },
  { id: 3, title: "Infosys announces a strategic technology partnership", source: "Mint", hoursAgo: 6, symbol: "INFY", category: "Company News", icon: "I", color: "purple",
    summary: "Partnerships can open new revenue streams, but the impact usually shows up over several quarters." },
  { id: 4, title: "Banking stocks lead a market rally", source: "Moneycontrol", hoursAgo: 7, symbol: "MARKET", category: "Global Markets", icon: "↗", color: "red", top: true,
    summary: "A broad banking rally lifts index heavyweights and can move individual bank stocks together." },
  { id: 5, title: "RBI policy decisions remain in market focus", source: "The Hindu", hoursAgo: 9, symbol: "ECONOMY", category: "Economy", icon: "₹", color: "orange",
    summary: "Interest-rate expectations influence banking and borrowing-heavy sectors the most." },
  { id: 6, title: "IT stocks attract attention amid demand outlook", source: "CNBC TV18", hoursAgo: 10, symbol: "IT SECTOR", category: "Sector News", icon: "⌁", color: "cyan",
    summary: "Sector-wide interest can move IT stocks such as TCS, Infosys and Wipro in the same direction.", tickers: ["TCS", "INFY", "WIPRO"] },
  { id: 7, title: "HDFC Bank announces a corporate update", source: "Economic Times", hoursAgo: 12, symbol: "HDFCBANK", category: "Company News", icon: "H", color: "blue",
    summary: "Corporate updates from large banks are watched closely for signs of loan growth and asset quality." },
  { id: 8, title: "SBI gains as public-sector banks see strong credit demand", source: "Business Standard", hoursAgo: 14, symbol: "SBIN", category: "Company News", icon: "S", color: "blue",
    summary: "Rising loan demand can support earnings for large public-sector lenders.", tickers: ["SBIN"] },
  { id: 9, title: "Tata Power expands its renewable capacity", source: "Mint", hoursAgo: 16, symbol: "TATAPOWER", category: "Company News", icon: "P", color: "green",
    summary: "Added renewable capacity supports growth expectations for the power sector.", tickers: ["TATAPOWER"] },
  { id: 10, title: "Wipro wins a new multi-year technology contract", source: "Economic Times", hoursAgo: 20, symbol: "WIPRO", category: "Company News", icon: "W", color: "purple",
    summary: "Large multi-year contracts give IT companies more predictable revenue.", tickers: ["WIPRO"] },
];

const wait = (ms = 120) => new Promise((resolve) => setTimeout(resolve, ms));

// ----- public API -------------------------------------------------------------

export async function getStocks() {
  const remote = await request("/stocks");
  if (remote) return remote;
  await wait();
  return Object.keys(CATALOG).map(buildStock);
}

export async function getStock(symbol) {
  const key = String(symbol || "").trim().toUpperCase();
  const remote = await request(`/stocks/${encodeURIComponent(key)}`);
  if (remote) return remote;
  await wait();
  return buildStock(key); // null when the symbol does not exist
}

export async function getStockHistory(symbol, period = "1D") {
  const key = String(symbol || "").trim().toUpperCase();
  const remote = await request(`/stocks/${encodeURIComponent(key)}/history?period=${period}`);
  if (remote) return remote;
  const stock = buildStock(key);
  if (!stock) return { labels: [], data: [] };
  return buildSeries(key, period, stock.price);
}

export async function getAnalysis(symbol) {
  const key = String(symbol || "").trim().toUpperCase();
  const remote = await request(`/stocks/${encodeURIComponent(key)}/analysis`);
  if (remote) return remote;
  await wait(250);
  return CATALOG[key]?.analysis || null;
}

export async function getIndices() {
  const remote = await request("/indices");
  if (remote) return remote;
  await wait();
  return Object.keys(INDEX_CATALOG).map((name) => buildIndex(name));
}

function emptyLiveIndex(name) {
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

function normalizeLiveIndex(name, source) {
  const value = Number.isFinite(source?.value) && source.value > 0 ? source.value : null;
  const prevClose = Number.isFinite(source?.prevClose) ? source.prevClose : null;
  const change = Number.isFinite(source?.change)
    ? source.change
    : Number.isFinite(value) && Number.isFinite(prevClose)
      ? value - prevClose
      : null;
  const changePercent = Number.isFinite(source?.changePercent)
    ? source.changePercent
    : Number.isFinite(change) && Number.isFinite(prevClose) && prevClose !== 0
      ? (change / prevClose) * 100
      : null;
  const sourceTimestamp = source?.asOf ?? source?.lastUpdated;
  const asOf =
    typeof sourceTimestamp === "string" && Number.isFinite(Date.parse(sourceTimestamp))
      ? new Date(sourceTimestamp).toISOString()
      : null;

  return {
    ...emptyLiveIndex(name),
    value,
    change,
    changePercent,
    prevClose,
    description: typeof source?.description === "string" ? source.description : null,
    trend: Array.isArray(source?.trend) ? source.trend.filter(Number.isFinite) : [],
    asOf,
  };
}

export function normalizeLiveIndices(remote) {
  const payload = Array.isArray(remote)
    ? remote
    : remote?.success === true && Array.isArray(remote.data)
      ? remote.data
      : [];
  const sources = payload
    .filter((item) => item && typeof (item.name ?? item.symbol) === "string")
    .map((item) => ({ ...item, name: item.name ?? item.symbol }))
    .filter((item) => item.name.trim());
  const sourceByName = new Map();
  sources.forEach((source) => {
    const key = source.name.trim().toUpperCase();
    if (!sourceByName.has(key)) sourceByName.set(key, source);
  });

  const indices = PRIMARY_MARKET_INDEX_NAMES.map((name) =>
    normalizeLiveIndex(name, sourceByName.get(name))
  );
  const knownNames = new Set(PRIMARY_MARKET_INDEX_NAMES);

  sources.forEach((source) => {
    const name = source.name.trim();
    const key = name.toUpperCase();
    if (knownNames.has(key) || !Number.isFinite(source.value) || source.value <= 0) return;
    knownNames.add(key);
    indices.push(normalizeLiveIndex(name, source));
  });

  return indices;
}

export async function getLiveIndices() {
  const unavailable = (reason) => ({
    indices: PRIMARY_MARKET_INDEX_NAMES.map((name) => emptyLiveIndex(name)),
    updatedAt: null,
    timestampSource: null,
    unavailableReason: reason,
  });

  if (!API_BASE) return unavailable("not-configured");

  const remote = await request("/market/indices", { useDemoFallback: false });
  if (
    !Array.isArray(remote) &&
    !(remote?.success === true && Array.isArray(remote.data))
  ) {
    return unavailable("unavailable");
  }

  const indices = normalizeLiveIndices(remote);

  if (!indices.some((index) => Number.isFinite(index.value))) {
    return unavailable("unavailable");
  }

  const sourceTimes = indices
    .filter((index) => Number.isFinite(index.value) && index.asOf)
    .map((index) => Date.parse(index.asOf))
    .filter(Number.isFinite);
  const latestSourceTime = sourceTimes.length
    ? new Date(Math.max(...sourceTimes)).toISOString()
    : null;

  return {
    indices,
    updatedAt: latestSourceTime || new Date().toISOString(),
    timestampSource: latestSourceTime ? "source" : "fetch",
    unavailableReason: null,
  };
}

export async function getGlobalMarkets() {
  if (!API_BASE) return [];
  const remote = await request("/global-markets");
  if (!Array.isArray(remote)) return [];

  const marketIds = new Set(["mumbai", "london", "new-york", "tokyo", "singapore", "hong-kong"]);
  return remote
    .filter((market) => market && marketIds.has(market.id))
    .map((market) => ({
      id: market.id,
      indexName: typeof market.indexName === "string" ? market.indexName : null,
      value: Number.isFinite(market.value) ? market.value : null,
      changePercent: Number.isFinite(market.changePercent) ? market.changePercent : null,
      asOf: typeof market.asOf === "string" ? market.asOf : null,
      sourceUrl: typeof market.sourceUrl === "string" ? market.sourceUrl : null,
    }));
}

export async function getIndex(name) {
  const key = String(name || "").trim().toUpperCase();
  const remote = await request(`/indices/${encodeURIComponent(key)}`);
  if (remote) return remote;
  await wait();
  return INDEX_CATALOG[key] ? buildIndex(key) : null;
}

function buildIndex(name) {
  const base = INDEX_CATALOG[name];
  const value = round(base.value * drift(name));
  const change = value - base.prevClose;
  return {
    name,
    value,
    prevClose: base.prevClose,
    change: round(change),
    changePercent: round((change / base.prevClose) * 100),
    description: base.description,
    trend: buildSeries(name, "1M", value).data.concat(value),
  };
}

export async function getCalendarEvents() {
  const remote = await request("/events");
  if (remote) return remote;
  await wait(80);
  // When the backend is configured, never fall back to made-up events
  return API_BASE ? [] : buildEvents();
}

export async function getNews() {
  const remote = await request("/news");
  if (remote) return remote;
  await wait(80);
  return NEWS.map((item) => ({
    ...item,
    publishedAt: new Date(Date.now() - item.hoursAgo * 3600000).toISOString(),
  }));
}

/*
Backend contract (for the API team)
-----------------------------------
Stock:  { symbol, company, exchange, sector, price, prevClose, change,
          changePercent, open, high, low, volume, previousVolume }
Analysis: { trend: "BUY"|"HOLD"|"SELL", confidence: 0-100, risk: "Low"|"Medium"|"High", insight }
Index:  { name, value, prevClose, change, changePercent, description, trend: [numbers], asOf?: ISO timestamp }
MarketIndex: { symbol, value, change, changePercent, lastUpdated: ISO timestamp }
History: { labels: [string], data: [number], ohlc?: [{ time: ISO date or epoch, open, high, low, close, closed?: boolean }] }
         Technical analysis requires chronological, timestamped historical OHLC; price-only fallback data is not used for indicators.
         Provide at least 200 valid closes where available for SMA 200; set closed: true to confirm the newest candle. The frontend does not synthesize candles.
CalendarEvent: { id, date: "YYYY-MM-DD", symbol, company, type, detail, description, color, verificationStatus?: "confirmed", sourceUrl?: "official/company/exchange source URL" }
NewsItem: { id, title, source, publishedAt (ISO), symbol, tickers?: [symbol], summary, url? (link to the full article), category, icon, color, top }
*/
