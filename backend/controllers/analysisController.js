import { analyzeStock, MLServiceError } from "../services/mlAnalysisService.js";
import { getDatasetSymbols } from "../services/analysisUniverseService.js";

// GET /api/analysis/symbols - tickers the ML dataset can actually analyse.
// Used by the AI Analyzer autocomplete and its "Try:" chips.
export function getAnalysisSymbols(_req, res) {
  const symbols = getDatasetSymbols();
  return res.json({
    success: true,
    data: symbols,
    count: symbols.length,
    timestamp: new Date().toISOString(),
  });
}

// POST /api/analysis  body: { "symbol": "RELIANCE" }
export async function postAnalysis(req, res, next) {
  try {
    const symbol = req.body?.symbol;
    const prediction = await analyzeStock(symbol);
    return res.json({ success: true, data: prediction, timestamp: new Date().toISOString() });
  } catch (error) {
    if (error instanceof MLServiceError) {
      return res.status(error.status).json({
        success: false,
        data: null,
        error: error.message,
        code: error.code,
      });
    }
    return next(error);
  }
}
