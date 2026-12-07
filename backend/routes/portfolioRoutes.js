import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { createTransaction, getHoldings, getTransactions, getPortfolioSummary, getPortfolioAllocation, getPortfolioPerformance } from "../controllers/portfolioController.js";

const router = express.Router();
router.use(protect);
router.get("/summary", getPortfolioSummary);
router.get("/performance", getPortfolioPerformance);
router.get("/allocation", getPortfolioAllocation);
router.get("/holdings", getHoldings);
router.get("/transactions", getTransactions);
router.post("/transactions", createTransaction);
router.post("/buy", (req, _res, next) => { req.body.transactionType = "BUY"; next(); }, createTransaction);
router.post("/sell", (req, _res, next) => { req.body.transactionType = "SELL"; next(); }, createTransaction);

export default router;
