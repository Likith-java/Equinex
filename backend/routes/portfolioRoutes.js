import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { createTransaction, getHoldings, getTransactions } from "../controllers/portfolioController.js";

const router = express.Router();
router.use(protect);
router.get("/holdings", getHoldings);
router.get("/transactions", getTransactions);
router.post("/transactions", createTransaction);

export default router;
