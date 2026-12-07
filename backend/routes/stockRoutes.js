import express from "express";
import {
  getHistoricalCandles,
  getPopularStocks,
  getStockQuote,
  searchInstruments,
  MarketDataError,
  UpstoxError,
} from "../services/marketData/marketDataProvider.js";

const router = express.Router();
const handle = (load) => async (req, res) => {
  try {
    const data = await load(req);
    res.json({ success: true, data, status: "available" });
  } catch (error) {
    const status = error.status || 502;
    const message = error.message || "Stock data is temporarily unavailable.";
    res.status(status).json({
      success: false,
      data: null,
      error: message,
      code: error.code || "MARKET_DATA_ERROR",
      status: "unavailable",
    });
  }
};

router.get("/search", handle((req) => searchInstruments(req.query.q)));
router.get("/quote/:symbol", handle((req) => getStockQuote(req.params.symbol, String(req.query.instrumentKey || ""))));
router.get("/history/:symbol", handle((req) => {
  const period = String(req.query.period || "1D").toUpperCase();
  if (!["1D", "1W", "1M", "3M", "6M", "1Y", "5Y"].includes(period)) {
    const error = new Error("Period must be 1D, 1W, 1M, 3M, 6M, 1Y, or 5Y.");
    error.status = 400;
    error.code = "INVALID_PERIOD";
    throw error;
  }
  return getHistoricalCandles(req.params.symbol, period, String(req.query.instrumentKey || ""));
}));
router.get("/popular", handle(() => getPopularStocks()));

export default router;
