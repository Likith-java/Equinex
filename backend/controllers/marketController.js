import crypto from "node:crypto";
import {
  createUpstoxAuthorization,
  exchangeUpstoxCode,
  getHistoricalCandles,
  getMarketIndices,
  getPopularStocks,
  getInstrumentQuotes,
  getUpstoxStatus,
  resolveInstrument,
  searchInstruments,
  UpstoxError,
  getStockQuote,
} from "../services/upstoxService.js";
import { issueMarketSocketTicket } from "../services/marketSocketService.js";

const oauthStates = new Map();
const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

export const getMarketStatus = (_req, res) => res.json(getUpstoxStatus());

export const getIndices = asyncRoute(async (_req, res) => {
  const data = await getMarketIndices();
  res.json({ success: true, data, updatedAt: new Date().toISOString() });
});

export const getStocks = asyncRoute(async (_req, res) => {
  res.json(await getPopularStocks());
});

export const searchStocks = asyncRoute(async (req, res) => {
  const q = String(req.query.q || "").trim();
  if (q.length > 80) return res.status(400).json({ ok: false, message: "Search query is too long." });
  res.json(await searchInstruments(q));
});

export const getStock = asyncRoute(async (req, res) => {
  res.json(await getStockQuote(req.params.symbol));
});

export const getQuotes = asyncRoute(async (req, res) => {
  res.json(await getInstrumentQuotes(req.body?.instrumentKeys || String(req.query.instrumentKeys || "").split(",").filter(Boolean)));
});

export const getGainers = asyncRoute(async (_req, res) => {
  const stocks = (await getPopularStocks()).filter((stock) => Number.isFinite(stock.changePercent) && stock.changePercent > 0).sort((a, b) => b.changePercent - a.changePercent);
  res.json({ stocks });
});

export const getLosers = asyncRoute(async (_req, res) => {
  const stocks = (await getPopularStocks()).filter((stock) => Number.isFinite(stock.changePercent) && stock.changePercent < 0).sort((a, b) => a.changePercent - b.changePercent);
  res.json({ stocks });
});

export const getHistoryByInstrument = asyncRoute(async (req, res) => {
  const period = String(req.query.period || "1D").toUpperCase();
  if (!["1D", "1W", "1M", "3M", "6M", "1Y"].includes(period)) return res.status(400).json({ ok: false, message: "Period must be 1D, 1W, 1M, 3M, 6M, or 1Y." });
  const instrumentKey = req.params.instrumentKey;
  const instrument = await verifyPortfolioInstrument("", instrumentKey);
  res.json(await getHistoricalCandles(instrument.trading_symbol, period, instrumentKey));
});

export const getStockHistory = asyncRoute(async (req, res) => {
  const period = String(req.query.period || "1D").toUpperCase();
  if (!["1D", "1W", "1M", "3M", "6M", "1Y"].includes(period)) {
    return res.status(400).json({ ok: false, message: "Period must be 1D, 1W, 1M, 3M, 6M, or 1Y." });
  }
  res.json(await getHistoricalCandles(req.params.symbol, period, String(req.query.instrumentKey || "")));
});

export const startUpstoxAuthorization = asyncRoute(async (_req, res) => {
  const state = crypto.randomBytes(32).toString("hex");
  const authorizationUrl = createUpstoxAuthorization(state);
  oauthStates.set(state, Date.now() + 5 * 60 * 1000);
  res.json({ authorizationUrl });
});

export const completeUpstoxAuthorization = asyncRoute(async (req, res) => {
  const { code, state, error } = req.query;
  const expiresAt = oauthStates.get(String(state || ""));
  oauthStates.delete(String(state || ""));
  if (error) return res.status(400).send("<h1>Upstox authorization was cancelled</h1><p>Return to Equinex and try again.</p>");
  if (!code || !expiresAt || expiresAt < Date.now()) return res.status(400).send("<h1>Upstox authorization expired</h1><p>Return to Equinex and start the connection again.</p>");
  await exchangeUpstoxCode(String(code));
  res.type("html").send("<h1>Upstox connected</h1><p>Live market data is now available. Return to Equinex.</p>");
});

export const createMarketStreamTicket = (req, res) => {
  const ticket = issueMarketSocketTicket(String(req.user._id));
  res.status(201).json({ ticket, expiresInSeconds: 30 });
};

export const verifyPortfolioInstrument = async (symbol, instrumentKey) => {
  try {
    return await resolveInstrument(symbol, instrumentKey);
  } catch (error) {
    if (error instanceof UpstoxError) throw error;
    throw new UpstoxError("The Upstox instrument could not be verified.", 502, "INSTRUMENT_LOOKUP_FAILED");
  }
};
