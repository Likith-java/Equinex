import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import {
  completeUpstoxAuthorization,
  createMarketStreamTicket,
  getIndices,
  getQuotes,
  getMarketStatus,
  getStock,
  getStockHistory,
  getHistoryByInstrument,
  getGainers,
  getLosers,
  getStocks,
  searchStocks,
  startUpstoxAuthorization,
} from "../controllers/marketController.js";

const router = express.Router();
router.get("/status", getMarketStatus);
router.get("/indices", getIndices);
router.get("/stocks", getStocks);
router.get("/stocks/search", searchStocks);
router.get("/search", searchStocks);
router.get("/gainers", getGainers);
router.get("/losers", getLosers);
router.get("/history/:instrumentKey", getHistoryByInstrument);
router.get("/quotes", getQuotes);
router.post("/quotes", getQuotes);
router.get("/stocks/:symbol/history", getStockHistory);
router.get("/stocks/:symbol", getStock);
router.get("/upstox/auth-url", protect, startUpstoxAuthorization);
router.get("/upstox/callback", completeUpstoxAuthorization);
router.post("/stream-ticket", protect, createMarketStreamTicket);

export default router;
