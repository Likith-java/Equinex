import { gunzipSync } from "node:zlib";

const API_ROOT = "https://api.upstox.com";
const INSTRUMENTS_URL = "https://assets.upstox.com/market-quote/instruments/exchange/complete.json.gz";
const REQUEST_TIMEOUT_MS = 10_000;
const cache = new Map();
let instruments = null;
let instrumentsFetchedAt = 0;
let runtimeToken = null;
let tokenExpiresAt = 0;
let tokenRejected = false;

export class UpstoxError extends Error {
  constructor(message, status = 502, code = "UPSTOX_UNAVAILABLE") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const normalizeSymbol = (value) => String(value || "").trim().toUpperCase();
const round2 = (value) => Math.round(value * 100) / 100;

function effectiveToken() {
  if (tokenRejected) return "";
  if (runtimeToken) {
    if (Date.now() < tokenExpiresAt - 60_000) return runtimeToken;
    runtimeToken = null;
    tokenRejected = true;
    return "";
  }
  return process.env.UPSTOX_ACCESS_TOKEN?.trim() || "";
}

function getTokenExpiry() {
  const offsetMs = 5.5 * 60 * 60 * 1000;
  const nowIst = new Date(Date.now() + offsetMs);
  const nextExpiryIst = new Date(nowIst);
  nextExpiryIst.setUTCHours(3, 30, 0, 0);
  if (nextExpiryIst <= nowIst) nextExpiryIst.setUTCDate(nextExpiryIst.getUTCDate() + 1);
  return nextExpiryIst.getTime() - offsetMs;
}

export function getUpstoxStatus() {
  const authorizationConfigured = Boolean(process.env.UPSTOX_CLIENT_ID && process.env.UPSTOX_CLIENT_SECRET && process.env.UPSTOX_REDIRECT_URI);
  const connected = Boolean(effectiveToken());
  return {
    provider: "Upstox", connected, authorizationConfigured,
    tokenExpiresAt: runtimeToken ? new Date(tokenExpiresAt).toISOString() : null,
    tokenExpired: tokenRejected,
    message: connected
      ? "Market data is connected to Upstox."
      : tokenRejected
        ? authorizationConfigured
          ? "The Upstox access token was rejected or expired. Reconnect Upstox to continue."
          : "The Upstox access token was rejected or expired. Configure OAuth credentials, then reconnect."
      : authorizationConfigured
        ? "Connect Upstox to load live market data. Access tokens expire daily."
        : "Configure the Upstox client ID, client secret, and redirect URI in backend/.env.",
  };
}

function cached(key) {
  const entry = cache.get(key);
  if (!entry || entry.expiresAt <= Date.now()) { cache.delete(key); return undefined; }
  return entry.value;
}

function cacheValue(key, value, ttl) {
  cache.set(key, { value, expiresAt: Date.now() + ttl });
  return value;
}

async function timedFetch(url, options = {}, retry = true) {
  let response;
  try {
    response = await fetch(url, { ...options, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch (error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      throw new UpstoxError("Upstox did not respond before the request timed out.", 504, "UPSTOX_TIMEOUT");
    }
    throw new UpstoxError("Could not reach Upstox. Check the backend network connection.", 502, "UPSTOX_NETWORK_ERROR");
  }
  if (response.status === 429 && retry) {
    const seconds = Number(response.headers.get("retry-after"));
    const delayMs = Number.isFinite(seconds) ? Math.min(Math.max(seconds * 1000, 250), 2000) : 750;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    return timedFetch(url, options, false);
  }
  return response;
}

async function upstoxRequest(path, { query } = {}) {
  const token = effectiveToken();
  if (!token) throw new UpstoxError("Upstox is not connected. Authorize the Upstox API first.", 503, "UPSTOX_NOT_CONNECTED");
  const url = new URL(path, API_ROOT);
  if (query) Object.entries(query).forEach(([key, value]) => url.searchParams.set(key, value));
  const response = await timedFetch(url, { headers: { Accept: "application/json", Authorization: `Bearer ${token}` } });
  const payload = await response.json().catch(() => ({}));
  if (response.status === 401 || response.status === 403) {
    tokenRejected = true;
    if (runtimeToken === token) runtimeToken = null;
    throw new UpstoxError("Upstox rejected the access token. Reauthorize the Upstox connection.", 401, "UPSTOX_TOKEN_EXPIRED");
  }
  if (!response.ok) {
    const rateLimited = response.status === 429;
    const message = rateLimited ? "Upstox rate limit reached. Please retry shortly." : payload.errors?.[0]?.message || payload.message || `Upstox returned HTTP ${response.status}.`;
    throw new UpstoxError(message, rateLimited ? 429 : 502, rateLimited ? "UPSTOX_RATE_LIMIT" : "UPSTOX_REQUEST_FAILED");
  }
  return payload;
}

export function createUpstoxAuthorization(state) {
  const { UPSTOX_CLIENT_ID: clientId, UPSTOX_CLIENT_SECRET: clientSecret, UPSTOX_REDIRECT_URI: redirectUri } = process.env;
  if (!clientId || !clientSecret || !redirectUri) throw new UpstoxError("Set UPSTOX_CLIENT_ID, UPSTOX_CLIENT_SECRET, and UPSTOX_REDIRECT_URI in backend/.env.", 503, "UPSTOX_OAUTH_NOT_CONFIGURED");
  const url = new URL("/v2/login/authorization/dialog", API_ROOT);
  url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: "code", state });
  return url.toString();
}

export async function exchangeUpstoxCode(code) {
  const { UPSTOX_CLIENT_ID: clientId, UPSTOX_CLIENT_SECRET: clientSecret, UPSTOX_REDIRECT_URI: redirectUri } = process.env;
  if (!clientId || !clientSecret || !redirectUri) throw new UpstoxError("Upstox OAuth is not configured.", 503, "UPSTOX_OAUTH_NOT_CONFIGURED");
  const response = await timedFetch(`${API_ROOT}/v2/login/authorization/token`, {
    method: "POST", headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code" }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.access_token) throw new UpstoxError(payload.errors?.[0]?.message || "Upstox authorization failed. Check your client credentials and registered redirect URI.", 502, "UPSTOX_OAUTH_FAILED");
  runtimeToken = payload.access_token;
  tokenExpiresAt = getTokenExpiry();
  tokenRejected = false;
  cache.clear();
  return { expiresAt: new Date(tokenExpiresAt).toISOString() };
}

export async function getInstrumentMaster({ force = false } = {}) {
  if (!force && instruments && Date.now() - instrumentsFetchedAt < 24 * 60 * 60 * 1000) return instruments;
  const response = await timedFetch(INSTRUMENTS_URL, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new UpstoxError("Could not download the Upstox instrument master.", 502, "UPSTOX_INSTRUMENTS_UNAVAILABLE");
  const bytes = Buffer.from(await response.arrayBuffer());
  let contents;
  try { contents = gunzipSync(bytes).toString("utf8"); } catch { contents = bytes.toString("utf8"); }
  try {
    const parsed = JSON.parse(contents);
    if (!Array.isArray(parsed)) throw new Error("Unexpected instrument data.");
    instruments = parsed;
    instrumentsFetchedAt = Date.now();
    return instruments;
  } catch {
    throw new UpstoxError("Upstox returned an invalid instrument master.", 502, "UPSTOX_INSTRUMENTS_INVALID");
  }
}

export async function resolveInstrument(symbol, explicitKey = "") {
  const normalized = normalizeSymbol(symbol);
  const key = String(explicitKey || "").trim();
  if (key && !/^(NSE_EQ|BSE_EQ)\|[A-Za-z0-9_-]+$/.test(key)) throw new UpstoxError("Invalid Upstox equity instrument key.", 400, "INVALID_INSTRUMENT_KEY");
  const master = await getInstrumentMaster();
  const found = master.find((item) => (item.segment === "NSE_EQ" || item.segment === "BSE_EQ") && item.instrument_type === "EQ" && (key ? item.instrument_key === key : normalizeSymbol(item.trading_symbol) === normalized));
  if (!found) throw new UpstoxError(`No current Upstox equity instrument was found for ${normalized || "that symbol"}.`, 404, "INSTRUMENT_NOT_FOUND");
  if (normalized && normalizeSymbol(found.trading_symbol) !== normalized) throw new UpstoxError("The instrument key does not match the selected symbol.", 400, "INSTRUMENT_MISMATCH");
  return found;
}

export async function searchInstruments(query) {
  const term = String(query || "").trim().toLowerCase();
  if (term.length < 2) return [];
  const master = await getInstrumentMaster();
  const matches = master.filter((item) => (item.segment === "NSE_EQ" || item.segment === "BSE_EQ") && item.instrument_type === "EQ")
    .filter((item) => [item.trading_symbol, item.name, item.short_name].some((value) => String(value || "").toLowerCase().includes(term)))
    .slice(0, 15);
  if (!matches.length) return [];
  let quotes = new Map();
  try { quotes = await quoteSnapshot(matches.map((item) => item.instrument_key)); } catch { /* Instrument search remains usable when live quotes are unavailable. */ }
  return matches.map((item) => normalizeQuote(item, quotes.get(item.instrument_key)) || {
    symbol: normalizeSymbol(item.trading_symbol), name: normalizeSymbol(item.trading_symbol),
    company: item.name || item.short_name || item.trading_symbol, sector: SECTORS[normalizeSymbol(item.trading_symbol)] || "Other",
    exchange: item.exchange, instrumentKey: item.instrument_key, price: null, prevClose: null,
    change: null, changePercent: null, open: null, high: null, low: null, volume: null, asOf: null,
  });
}

const POPULAR_SYMBOLS = ["RELIANCE", "TCS", "INFY", "HDFCBANK", "TATAPOWER", "SBIN", "WIPRO"];
const SECTORS = { RELIANCE: "Energy", TCS: "IT", INFY: "IT", HDFCBANK: "Banking", TATAPOWER: "Power", SBIN: "Banking", WIPRO: "IT" };

async function quoteSnapshot(keys) {
  const unique = [...new Set(keys.filter(Boolean))];
  const missing = unique.filter((key) => !cached(`quote:${key}`));
  for (let i = 0; i < missing.length; i += 500) {
    const payload = await upstoxRequest("/v3/market-quote/quotes", { query: { instrument_key: missing.slice(i, i + 500).join(",") } });
    for (const [responseKey, quote] of Object.entries(payload.data || {})) {
      const key = quote.instrument_token || responseKey.replace(":", "|");
      cacheValue(`quote:${key}`, quote, 5000);
    }
  }
  return new Map(unique.map((key) => [key, cached(`quote:${key}`)]).filter(([, value]) => value));
}

function normalizeQuote(instrument, quote) {
  if (!quote || !Number.isFinite(quote.last_price)) return null;
  const prevClose = Number.isFinite(quote.prev_close_price) ? quote.prev_close_price : Number.isFinite(quote.ohlc?.close) ? quote.ohlc.close : null;
  const change = Number.isFinite(quote.net_change) ? quote.net_change : Number.isFinite(prevClose) ? round2(quote.last_price - prevClose) : null;
  return {
    symbol: normalizeSymbol(instrument.trading_symbol), name: normalizeSymbol(instrument.trading_symbol),
    company: instrument.name || instrument.short_name || instrument.trading_symbol,
    sector: SECTORS[normalizeSymbol(instrument.trading_symbol)] || "Other", exchange: instrument.exchange,
    instrumentKey: instrument.instrument_key, price: quote.last_price, prevClose, change,
    changePercent: Number.isFinite(change) && Number.isFinite(prevClose) && prevClose !== 0 ? round2(change / prevClose * 100) : null,
    open: Number.isFinite(quote.ohlc?.open) ? quote.ohlc.open : null,
    high: Number.isFinite(quote.ohlc?.high) ? quote.ohlc.high : null,
    low: Number.isFinite(quote.ohlc?.low) ? quote.ohlc.low : null,
    volume: Number.isFinite(quote.volume) ? quote.volume : quote.ohlc?.volume ?? null,
    asOf: quote.timestamp || null,
  };
}

export async function getPopularStocks() {
  const master = await getInstrumentMaster();
  const symbols = new Set(POPULAR_SYMBOLS);
  const selected = master.filter((item) => item.segment === "NSE_EQ" && item.instrument_type === "EQ" && symbols.has(normalizeSymbol(item.trading_symbol)));
  const quotes = await quoteSnapshot(selected.map((item) => item.instrument_key));
  return selected.map((item) => normalizeQuote(item, quotes.get(item.instrument_key))).filter(Boolean);
}

export async function getStockQuote(symbol) {
  const instrument = await resolveInstrument(symbol);
  const quote = (await quoteSnapshot([instrument.instrument_key])).get(instrument.instrument_key);
  const result = normalizeQuote(instrument, quote);
  if (!result) throw new UpstoxError("Upstox did not return a quote for this instrument.", 404, "QUOTE_UNAVAILABLE");
  return result;
}

export async function getInstrumentQuotes(instrumentKeys) {
  if (!Array.isArray(instrumentKeys) || instrumentKeys.length < 1 || instrumentKeys.length > 100) {
    throw new UpstoxError("Provide between 1 and 100 instrument keys.", 400, "INVALID_INSTRUMENT_KEYS");
  }
  const keys = [...new Set(instrumentKeys.map((key) => String(key || "").trim()))];
  const master = await getInstrumentMaster();
  const requested = new Set(keys);
  const instrumentsForKeys = master.filter((item) => requested.has(item.instrument_key) && ["NSE_EQ", "BSE_EQ"].includes(item.segment) && item.instrument_type === "EQ");
  if (instrumentsForKeys.length !== requested.size) throw new UpstoxError("One or more equity instrument keys are not in the current Upstox instrument master.", 400, "INVALID_INSTRUMENT_KEY");
  const quotes = await quoteSnapshot(keys);
  return instrumentsForKeys.map((item) => normalizeQuote(item, quotes.get(item.instrument_key))).filter(Boolean);
}

const INDEX_DEFINITIONS = [
  { name: "NIFTY 50", segment: "NSE_INDEX", candidates: ["NIFTY 50", "NIFTY50"] },
  { name: "SENSEX", segment: "BSE_INDEX", candidates: ["SENSEX", "S&P BSE SENSEX"] },
  { name: "BANK NIFTY", segment: "NSE_INDEX", candidates: ["NIFTY BANK", "BANK NIFTY", "NIFTY BANK INDEX"] },
];

export async function getMarketIndices() {
  const master = await getInstrumentMaster();
  const resolved = INDEX_DEFINITIONS.map((definition) => ({
    ...definition,
    instrument: master.find((item) => item.segment === definition.segment && item.instrument_type === "INDEX" && definition.candidates.includes(normalizeSymbol(item.trading_symbol || item.name))),
  }));
  const found = resolved.filter((item) => item.instrument);
  const quotes = found.length ? await quoteSnapshot(found.map((item) => item.instrument.instrument_key)) : new Map();
  return resolved.map(({ name, instrument }) => {
    const live = instrument ? normalizeQuote(instrument, quotes.get(instrument.instrument_key)) : null;
    return {
      name, value: live?.price ?? null, prevClose: live?.prevClose ?? null, change: live?.change ?? null,
      changePercent: live?.changePercent ?? null, asOf: live?.asOf ?? null,
      instrumentKey: instrument?.instrument_key || null, available: Boolean(live),
      description: instrument ? `Tracks ${name} on ${instrument.exchange}.` : null,
    };
  });
}

const HISTORY_PERIODS = {
  "1W": { unit: "days", interval: 1, days: 7 }, "1M": { unit: "days", interval: 1, days: 31 },
  "3M": { unit: "days", interval: 1, days: 93 }, "6M": { unit: "days", interval: 1, days: 186 },
  "1Y": { unit: "days", interval: 1, days: 366 },
};

export async function getHistoricalCandles(symbol, period = "1D", explicitKey = "") {
  const instrument = await resolveInstrument(symbol, explicitKey);
  const normalizedPeriod = String(period).toUpperCase();
  const key = `history:${instrument.instrument_key}:${normalizedPeriod}`;
  const prior = cached(key);
  if (prior) return prior;
  const to = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const date = (value) => value.toISOString().slice(0, 10);
  let path;
  if (normalizedPeriod === "1D") {
    path = `/v3/historical-candle/intraday/${encodeURIComponent(instrument.instrument_key)}/minutes/1`;
  } else {
    const config = HISTORY_PERIODS[normalizedPeriod] || HISTORY_PERIODS["1M"];
    const from = new Date(to);
    from.setUTCDate(from.getUTCDate() - config.days);
    path = `/v3/historical-candle/${encodeURIComponent(instrument.instrument_key)}/${config.unit}/${config.interval}/${date(to)}/${date(from)}`;
  }
  const payload = await upstoxRequest(path);
  const ohlc = (payload.data?.candles || []).map(([time, open, high, low, close, volume]) => ({
    time, open: Number(open), high: Number(high), low: Number(low), close: Number(close), volume: Number(volume || 0),
  })).filter((candle) => [candle.open, candle.high, candle.low, candle.close].every(Number.isFinite))
    .sort((first, second) => Date.parse(first.time) - Date.parse(second.time));
  return cacheValue(key, { symbol: normalizeSymbol(symbol), period: normalizedPeriod, labels: ohlc.map((candle) => candle.time), data: ohlc.map((candle) => candle.close), ohlc }, 60_000);
}

export function getMarketFeedAccessToken() {
  const token = effectiveToken();
  if (!token) throw new UpstoxError("Upstox market streaming is not connected.", 503, "UPSTOX_NOT_CONNECTED");
  return token;
}

export async function getMarketFeedAuthorizationUrl() {
  const payload = await upstoxRequest("/v3/feed/market-data-feed/authorize");
  const url = payload.data?.authorized_redirect_uri;
  if (!url) throw new UpstoxError("Upstox did not return a market feed URL.");
  return url;
}
