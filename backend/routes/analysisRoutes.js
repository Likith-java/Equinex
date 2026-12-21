import express from "express";
import { getAnalysisSymbols, postAnalysis } from "../controllers/analysisController.js";

const router = express.Router();

router.get("/symbols", getAnalysisSymbols);
router.post("/", postAnalysis);

export default router;
