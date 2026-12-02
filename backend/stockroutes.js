import express from "express";
import { getStockHistory, getStockQuote, searchStocks } from "./services/eodhdService.js";
const router = express.Router();

// Search stocks
router.get("/search", async (req, res) => {
    try {
        const { q } = req.query;

        if (!q) {
            return res.status(400).json({
                success: false,
                message: "Search query is required"
            });
        }

        const data = await searchStocks(q);

        res.json({
            success: true,
            data
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

// Get stock quote
router.get("/quote/:symbol", async (req, res) => {
    try {
        const data = await getStockQuote(req.params.symbol);

        res.json({
            success: true,
            data
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

// Get historical data
router.get("/history/:symbol", async (req, res) => {
    try {
        const { from, to } = req.query;

        const data = await getStockHistory(
            req.params.symbol,
            from,
            to
        );

        res.json({
            success: true,
            data
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

export default router;
