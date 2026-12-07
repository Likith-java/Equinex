import {
  getMarketIndices,
  getHistoricalCandles,
  getPopularStocks,
  getInstrumentQuotes,
  getMarketStatus as getProviderStatus,
  resolveInstrument,
  searchInstruments,
  getStockQuote,
  getMovers,
  getMostActive,
  MarketDataError,
  UpstoxError,
} from "../services/marketData/marketDataProvider.js";
const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const isAvailable = (data) => Array.isArray(data)
  ? data.some((item) => item?.available !== false && (Number.isFinite(item?.price) || Number.isFinite(item?.value) || Number.isFinite(item?.changePercent) || Number.isFinite(item?.percentChange)))
  : Boolean(data && (Number.isFinite(data.price) || Number.isFinite(data.value) || data.points?.length || data.ohlc?.length || data.gainers?.length || data.losers?.length || data.stocks?.length));
const sendMarketData = (res, data) => res.json({ success: true, data, timestamp: new Date().toISOString(), source: "MarketData", status: isAvailable(data) ? "available" : "unavailable" });
const sendStockData = (res, data) => res.json({ success: true, data, timestamp: new Date().toISOString(), source: "MarketData", status: isAvailable(data) ? "available" : "unavailable" });

export const getMarketStatus = (_req, res) => res.json(getProviderStatus());

export const getIndices = asyncRoute(async (_req, res) => {
  const data = await getMarketIndices();
  sendMarketData(res, data);
});

export const getStocks = asyncRoute(async (_req, res) => {
  sendStockData(res, await getPopularStocks());
});

export const searchStocks = asyncRoute(async (req, res) => {
  const q = String(req.query.q || "").trim();
  if (q.length > 80) return res.status(400).json({ success: false, data: null, error: "Search query is too long.", status: "unavailable" });
  sendStockData(res, await searchInstruments(q));
});

export const getStock = asyncRoute(async (req, res) => {
  sendStockData(res, await getStockQuote(req.params.symbol, String(req.query.instrumentKey || "")));
});

export const getQuotes = asyncRoute(async (req, res) => {
  sendStockData(res, await getInstrumentQuotes(req.body?.instrumentKeys || String(req.query.instrumentKeys || "").split(",").filter(Boolean)));
});

export const getGainers = asyncRoute(async (_req, res) => {
  sendStockData(res, { stocks: (await getMovers()).gainers });
});

export const getLosers = asyncRoute(async (_req, res) => {
  sendStockData(res, { stocks: (await getMovers()).losers });
});

export const getMostActiveRoute = asyncRoute(async (_req, res) => sendStockData(res, { stocks: await getMostActive() }));
export const getMoversRoute = asyncRoute(async (_req, res) => sendStockData(res, await getMovers()));

export const getHistoryByInstrument = asyncRoute(async (req, res) => {
  const period = String(req.query.period || "1D").toUpperCase();
  if (!["1D", "1W", "1M", "3M", "6M", "1Y"].includes(period)) return res.status(400).json({ success: false, data: null, error: "Period must be 1D, 1W, 1M, 3M, 6M, or 1Y.", status: "unavailable" });
  const instrumentKey = req.params.instrumentKey;
  const instrument = await verifyPortfolioInstrument("", instrumentKey);
  sendStockData(res, await getHistoricalCandles(instrument.trading_symbol, period, instrumentKey));
});

export const getStockHistory = asyncRoute(async (req, res) => {
  const period = String(req.query.period || "1D").toUpperCase();
  if (!["1D", "1W", "1M", "3M", "6M", "1Y", "5Y"].includes(period)) {
    return res.status(400).json({ success: false, data: null, error: "Period must be 1D, 1W, 1M, 3M, 6M, or 1Y.", status: "unavailable" });
  }
  sendStockData(res, await getHistoricalCandles(req.params.symbol, period, String(req.query.instrumentKey || "")));
});

export const verifyPortfolioInstrument = async (symbol, instrumentKey) => {
  try {
    return await resolveInstrument(symbol, instrumentKey);
  } catch (error) {
    const legacy = !symbol && /^(?:NSE|BSE)_EQ\|([A-Za-z0-9&-]{1,25})$/.exec(String(instrumentKey || ""));
    if (legacy) {
      try { return await resolveInstrument(legacy[1]); } catch (fallbackError) { error = fallbackError; }
    }
    if (error instanceof UpstoxError) throw new MarketDataError(error.message, error.status, error.code);
    if (error instanceof MarketDataError) throw error;
    throw new MarketDataError("The stock symbol could not be verified.", 502, "INSTRUMENT_LOOKUP_FAILED");
  }
};
