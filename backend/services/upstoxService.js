import { gunzipSync } from "node:zlib";
import { decryptUpstoxToken, isTokenEncryptionKeyConfigured, readUpstoxCredential, recordUpstoxCredentialState, saveUpstoxCredential } from "./upstoxTokenStore.js";

const API_ROOT = "https://api.upstox.com";
const INSTRUMENTS_URL = "https://assets.upstox.com/market-quote/instruments/exchange/complete.json.gz";
const REQUEST_TIMEOUT_MS = 10_000;
const cache = new Map();
const pendingQuotes = new Map();
let instruments = null;
let instrumentsFetchedAt = 0;
let runtimeToken = null;
let tokenExpiresAt = 0;
let tokenRejected = false;
let tokenSource = "none";
let persistentRecordExists = false;
let tokenStoreReady = false;
let tokenStoreError = false;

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
    if (tokenExpiresAt && Date.now() < tokenExpiresAt - 60_000) return runtimeToken;
    runtimeToken = null;
    tokenRejected = true;
    if (tokenSource === "oauth-persistent") {
      recordUpstoxCredentialState("expired", tokenSource, new Date(tokenExpiresAt)).catch(() => { tokenStoreError = true; });
    }
    return "";
  }
  return "";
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
    tokenExpiresAt: tokenExpiresAt ? new Date(tokenExpiresAt).toISOString() : null,
    tokenExpired: tokenRejected,
    authMethod: tokenSource,
    tokenStorage: tokenStoreError
      ? "unavailable"
      : !tokenStoreReady
        ? "not-initialized"
        : isTokenEncryptionKeyConfigured()
          ? "mongodb-encrypted"
          : "encryption-key-missing",
    message: connected
      ? "Market data is connected to Upstox."
      : tokenStoreError
        ? "Secure Upstox token storage is unavailable. Check MongoDB and UPSTOX_TOKEN_ENCRYPTION_KEY."
      : tokenRejected
        ? authorizationConfigured
          ? "The Upstox access token was rejected or expired. Reconnect Upstox to continue."
          : "The Upstox access token was rejected or expired. Configure OAuth credentials, then reconnect."
      : authorizationConfigured
        ? "Connect Upstox to load live market data. Access tokens expire daily."
        : "Configure the Upstox client ID, client secret, and redirect URI in backend/.env.",
  };
}

export async function initializeUpstoxToken() {
  runtimeToken = null;
  tokenExpiresAt = 0;
  tokenRejected = false;
  tokenSource = "none";
  persistentRecordExists = false;
  tokenStoreReady = false;
  tokenStoreError = false;
  try {
    const stored = await readUpstoxCredential();
    tokenStoreReady = true;
    if (stored) {
      persistentRecordExists = true;
      tokenSource = stored.authMethod || "oauth-persistent";
      tokenExpiresAt = stored.expiresAt ? new Date(stored.expiresAt).getTime() : 0;
      if (stored.status !== "active" || !tokenExpiresAt || tokenExpiresAt <= Date.now()) {
        tokenRejected = true;
        if (stored.status === "active") {
          await recordUpstoxCredentialState("expired", tokenSource, stored.expiresAt);
        }
        return;
      }
      runtimeToken = decryptUpstoxToken(stored);
      tokenSource = "oauth-persistent";
      return;
    }
  } catch {
    // Fail closed: a failed or undecryptable persistent record must never fall
    // through to a possibly stale environment token.
    tokenRejected = true;
    tokenStoreError = true;
    tokenSource = "none";
    return;
  }

  if (!persistentRecordExists) {
    const environmentToken = process.env.UPSTOX_ACCESS_TOKEN?.trim();
    if (environmentToken) {
      runtimeToken = environmentToken;
      tokenSource = "environment";
      tokenExpiresAt = getTokenExpiry();
    }
  }
}

async function rejectCurrentToken() {
  const rejectedSource = tokenSource;
  const rejectedExpiry = tokenExpiresAt ? new Date(tokenExpiresAt) : null;
  runtimeToken = null;
  tokenRejected = true;
  try {
    if (tokenStoreReady && rejectedSource !== "none") {
      await recordUpstoxCredentialState("rejected", rejectedSource, rejectedExpiry);
      persistentRecordExists = true;
    }
  } catch {
    tokenStoreError = true;
  }
}

function cached(key) {
  const entry = cache.get(key);
  if (!entry || entry.expiresAt <= Date.now()) { cache.delete(key); return undefined; }
  return entry.value;
}

function cacheValue(key, value, ttl) {
  cache.set(key, { value, expiresAt: Date.now() + ttl });
  if (cache.size > 6000) cache.delete(cache.keys().next().value);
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
    await rejectCurrentToken();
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
  }, false);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.access_token) throw new UpstoxError(payload.errors?.[0]?.message || "Upstox authorization failed. Check your client credentials and registered redirect URI.", 502, "UPSTOX_OAUTH_FAILED");
  const expiry = getTokenExpiry();
  try {
    await saveUpstoxCredential(payload.access_token, new Date(expiry));
  } catch (error) {
    throw new UpstoxError(
      error?.code === "UPSTOX_TOKEN_KEY_NOT_CONFIGURED"
        ? "Configure UPSTOX_TOKEN_ENCRYPTION_KEY before connecting Upstox."
        : "The Upstox token could not be stored securely. Check MongoDB and token encryption configuration.",
      503,
      error?.code || "UPSTOX_TOKEN_STORE_FAILED"
    );
  }
  runtimeToken = payload.access_token;
  tokenExpiresAt = expiry;
  tokenRejected = false;
  tokenSource = "oauth-persistent";
  persistentRecordExists = true;
  tokenStoreReady = true;
  tokenStoreError = false;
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
  if (key && !/^(NSE_EQ|BSE_EQ)\|[A-Za-z0-9&_-]+$/.test(key)) throw new UpstoxError("Invalid Upstox equity instrument key.", 400, "INVALID_INSTRUMENT_KEY");
  const master = await getInstrumentMaster();
  const legacyKey = /^(NSE|BSE)_EQ\|/.test(key) && normalizeSymbol(key.split("|").at(-1)) === normalized;
  const found = master.find((item) => (item.segment === "NSE_EQ" || item.segment === "BSE_EQ") && item.instrument_type === "EQ" && (key && !legacyKey ? item.instrument_key === key : normalizeSymbol(item.trading_symbol) === normalized));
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
  const missing = unique.filter((key) => !cached(`quote:${key}`) && !pendingQuotes.has(key));
  const tasks = [];
  for (let i = 0; i < missing.length; i += 500) {
    const group = missing.slice(i, i + 500);
    const task = upstoxRequest("/v3/market-quote/quotes", { query: { instrument_key: group.join(",") } }).then((payload) => {
      for (const [responseKey, quote] of Object.entries(payload.data || {})) {
        const key = quote.instrument_token || responseKey.replace(":", "|");
        cacheValue(`quote:${key}`, quote, 5000);
      }
    }).finally(() => group.forEach((key) => pendingQuotes.delete(key)));
    group.forEach((key) => pendingQuotes.set(key, task));
    tasks.push(task);
  }
  const waitForExisting = unique.map((key) => pendingQuotes.get(key)).filter(Boolean);
  await Promise.all([...new Set([...tasks, ...waitForExisting])]);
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
    asOf: quote.last_trade_time || quote.timestamp || null, source: "Upstox", dataStatus: "latest-available",
  };
}

export async function getPopularStocks() {
  const master = await getInstrumentMaster();
  const symbols = new Set(POPULAR_SYMBOLS);
  const selected = master.filter((item) => item.segment === "NSE_EQ" && item.instrument_type === "EQ" && symbols.has(normalizeSymbol(item.trading_symbol)));
  const quotes = await quoteSnapshot(selected.map((item) => item.instrument_key));
  return selected.map((item) => normalizeQuote(item, quotes.get(item.instrument_key))).filter(Boolean);
}

async function getEquitySnapshots() {
  const key = "market:equity-snapshots";
  const prior = cached(key);
  if (prior) return prior;
  const master = await getInstrumentMaster();
  const equities = master.filter((item) => item.segment === "NSE_EQ" && item.instrument_type === "EQ" && item.instrument_key);
  const all = [];
  for (let index = 0; index < equities.length; index += 500) {
    const group = equities.slice(index, index + 500);
    const quotes = await quoteSnapshot(group.map((item) => item.instrument_key));
    for (const item of group) {
      const quote = normalizeQuote(item, quotes.get(item.instrument_key));
      if (quote && Number.isFinite(quote.changePercent)) all.push(quote);
    }
  }
  return cacheValue(key, all, 5 * 60_000);
}

export async function getMovers() {
  const rows = await getEquitySnapshots();
  const ordered = [...rows].sort((a, b) => b.changePercent - a.changePercent);
  return { gainers: ordered.filter((item) => item.changePercent > 0).slice(0, 10), losers: ordered.filter((item) => item.changePercent < 0).reverse().slice(0, 10) };
}

export async function getMostActive() {
  const rows = await getEquitySnapshots();
  return [...rows].sort((a, b) => (b.volume || 0) - (a.volume || 0)).slice(0, 20);
}

export function getMarketStatus() {
  const status = getUpstoxStatus();
  return { ...status, configured: status.authorizationConfigured || status.connected, dataStatus: status.connected ? "live" : "unavailable" };
}

export async function getStockQuote(symbol, explicitKey = "") {
  const instrument = await resolveInstrument(symbol, explicitKey);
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
  const byKey = new Map(master.filter((item) => ["NSE_EQ", "BSE_EQ"].includes(item.segment) && item.instrument_type === "EQ").map((item) => [item.instrument_key, item]));
  const resolved = await Promise.all(keys.map(async (key) => {
    const direct = byKey.get(key);
    if (direct) return { requestedKey: key, instrument: direct };
    const match = /^(?:NSE|BSE)_EQ\|([A-Za-z0-9&-]{1,25})$/.exec(key);
    if (!match) throw new UpstoxError("One or more equity instrument keys are invalid.", 400, "INVALID_INSTRUMENT_KEY");
    return { requestedKey: key, instrument: await resolveInstrument(match[1]) };
  }));
  const quotes = await quoteSnapshot(resolved.map(({ instrument }) => instrument.instrument_key));
  return resolved.map(({ requestedKey, instrument }) => ({ ...normalizeQuote(instrument, quotes.get(instrument.instrument_key)), instrumentKey: requestedKey, upstoxInstrumentKey: instrument.instrument_key })).filter((item) => Number.isFinite(item.price));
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
  "1Y": { unit: "days", interval: 1, days: 366 }, "5Y": { unit: "months", interval: 1, days: 1826 },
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
  const points = ohlc.map((candle) => ({ date: candle.time.slice(0, 10), price: candle.close, volume: candle.volume }));
  return cacheValue(key, { symbol: normalizeSymbol(symbol), period: normalizedPeriod, labels: ohlc.map((candle) => candle.time), data: ohlc.map((candle) => candle.close), points, ohlc, source: "Upstox", dataStatus: normalizedPeriod === "1D" ? "live" : "historical" }, normalizedPeriod === "1D" ? 60_000 : 15 * 60_000);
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
