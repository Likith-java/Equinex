import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import {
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
  getMostActiveRoute,
  getMoversRoute,
} from "../controllers/marketController.js";
import { getNews } from "../controllers/newsController.js";
import { issueMarketSocketTicket } from "../services/marketSocketService.js";

const router = express.Router();
router.get("/status", getMarketStatus);
router.get("/news", getNews);
router.post("/stream-ticket", protect, (req, res) => res.json({ ticket: issueMarketSocketTicket(String(req.user._id)) }));
router.get("/indices", getIndices);
router.get("/stocks", getStocks);
router.get("/stocks/search", searchStocks);
router.get("/search", searchStocks);
router.get("/gainers", getGainers);
router.get("/losers", getLosers);
router.get("/most-active", getMostActiveRoute);
router.get("/movers", getMoversRoute);
router.get("/history/:instrumentKey", getHistoryByInstrument);
router.get("/quotes", getQuotes);
router.post("/quotes", getQuotes);
router.get("/stocks/:symbol/history", getStockHistory);
router.get("/stocks/:symbol", getStock);

export default router;
