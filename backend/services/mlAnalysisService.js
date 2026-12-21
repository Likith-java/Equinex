// Adapter for the existing Python FastAPI inference service.
//
// This module owns everything that is specific to talking to the ML service:
// symbol compatibility, timeouts, upstream error translation and response
// normalisation for the existing AI Analyser UI.  No model, preprocessing or
// prediction logic is duplicated here -- the ML service remains the only
// source of predictions.

const DEFAULT_ML_SERVICE_URL = "http://127.0.0.1:8000";
const DEFAULT_ML_TIMEOUT_MS = 8000;
const DEFAULT_SYMBOL_SUFFIX = ".NS"; // the ML dataset is yfinance NSE data (*.NS.csv)

// Mirrors the ML service's own symbol validation (api/schemas.py + inference/predictor.py).
const SYMBOL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const EXCHANGE_SUFFIX_PATTERN = /\.[A-Z]{2,}$/;

export class MLServiceError extends Error {
  constructor(message, { status = 502, code = "ML_SERVICE_ERROR", cause } = {}) {
    super(message);
    this.name = "MLServiceError";
    this.status = status;
    this.code = code;
    if (cause !== undefined) this.cause = cause;
  }
}

const TREND_TO_FRONTEND = Object.freeze({ UP: "BUY", DOWN: "SELL", SIDEWAYS: "HOLD" });
const RISK_TO_FRONTEND = Object.freeze({ LOW: "Low", MEDIUM: "Medium", HIGH: "High" });

function config() {
  const rawUrl = (process.env.ML_SERVICE_URL || DEFAULT_ML_SERVICE_URL).trim();
  const url = rawUrl.replace(/\/+$/, "");
  const parsedTimeout = Number(process.env.ML_SERVICE_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(parsedTimeout) && parsedTimeout > 0
    ? parsedTimeout
    : DEFAULT_ML_TIMEOUT_MS;
  const rawSuffix = (process.env.ML_SYMBOL_SUFFIX || DEFAULT_SYMBOL_SUFFIX).trim().toUpperCase();
  const suffix = EXCHANGE_SUFFIX_PATTERN.test(rawSuffix) ? rawSuffix : DEFAULT_SYMBOL_SUFFIX;
  return { url, timeoutMs, suffix };
}

/**
 * Validate a symbol and resolve it to the filename-compatible ML symbol.
 * The ML predictor reads data/raw/<symbol>.csv, and every one of the 260
 * dataset files is named <TICKER>.NS.csv.  Already-suffixed symbols are left
 * untouched so no ticker ever gets two suffixes.
 */
export function normalizeSymbol(input) {
  if (typeof input !== "string" || !input.trim()) {
    throw new MLServiceError("Enter a valid stock symbol.", { status: 400, code: "INVALID_SYMBOL" });
  }
  const symbol = input.trim().toUpperCase();
  if (!SYMBOL_PATTERN.test(symbol) || symbol.includes("..")) {
    throw new MLServiceError("The stock symbol contains invalid characters.", { status: 400, code: "INVALID_SYMBOL" });
  }
  if (EXCHANGE_SUFFIX_PATTERN.test(symbol)) return symbol;
  return `${symbol}${config().suffix}`;
}

/**
 * Translate a controlled FastAPI error body into a safe, user-facing error.
 * Upstream URLs, codes and stack traces are never forwarded verbatim.
 */
function translateUpstreamError(status, payload) {
  const errorCode = typeof payload?.error === "string" ? payload.error : "";

  if (status === 422) {
    if (errorCode === "insufficient_data") {
      return new MLServiceError(
        "There is not enough historical data in the ML dataset for this stock.",
        { status: 422, code: "INSUFFICIENT_DATA" }
      );
    }
    if (errorCode === "invalid_symbol") {
      return new MLServiceError(
        "AI analysis is not available for this stock symbol in the current ML dataset.",
        { status: 422, code: "UNSUPPORTED_SYMBOL" }
      );
    }
    return new MLServiceError("The stock symbol could not be analysed.", { status: 400, code: "INVALID_SYMBOL" });
  }

  if (status === 503) {
    return new MLServiceError(
      "The AI analysis service is starting up. Please try again shortly.",
      { status: 503, code: "MODEL_NOT_READY" }
    );
  }

  if (status === 502) {
    return new MLServiceError(
      "Historical data for this stock could not be loaded by the AI service.",
      { status: 502, code: "ML_DATA_ERROR" }
    );
  }

  return new MLServiceError("The AI analysis could not be completed. Please try again.", {
    status: 502,
    code: "INFERENCE_FAILED",
  });
}

async function requestPrediction(symbol) {
  const { url, timeoutMs } = config();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${url}/predict`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ symbol }),
      signal: controller.signal,
    });

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok) throw translateUpstreamError(response.status, payload);
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new MLServiceError("The AI analysis service returned an invalid response.", {
        status: 502,
        code: "ML_BAD_RESPONSE",
      });
    }
    return payload;
  } catch (error) {
    if (error instanceof MLServiceError) throw error;
    if (error?.name === "AbortError") {
      throw new MLServiceError("The AI analysis service timed out. Please try again.", {
        status: 504,
        code: "ML_TIMEOUT",
        cause: error,
      });
    }
    throw new MLServiceError("The AI analysis service is currently unavailable.", {
      status: 503,
      code: "ML_UNAVAILABLE",
      cause: error,
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Convert the model's response into the shape the existing AI Analyser uses,
 * while preserving the original prediction and all model detail fields.
 */
export function normalizePrediction(raw) {
  const rawTrend = typeof raw.trend === "string" ? raw.trend.toUpperCase() : "";
  const rawRisk = typeof raw.risk === "string" ? raw.risk.toUpperCase() : "";
  const rawConfidence = Number(raw.confidence);

  if (!Number.isFinite(rawConfidence)) {
    throw new MLServiceError("The AI analysis service returned an invalid confidence value.", {
      status: 502,
      code: "ML_BAD_RESPONSE",
    });
  }

  // Multiply by 100 exactly once and round to two decimal places.
  const confidence = Math.round(rawConfidence * 100 * 100) / 100;

  return {
    symbol: typeof raw.symbol === "string" ? raw.symbol : null,
    // Frontend-compatible values (existing BUY/SELL/HOLD and Low/Medium/High styling).
    trend: TREND_TO_FRONTEND[rawTrend] || "HOLD",
    confidence,
    risk: RISK_TO_FRONTEND[rawRisk] || "Medium",
    // Original, unmodified model output.
    modelTrend: rawTrend || null,
    modelConfidence: rawConfidence,
    modelRisk: rawRisk || null,
    // Preserved model information.
    indicators: raw.indicators ?? null,
    model_predictions: raw.model_predictions ?? null,
    ensemble: raw.ensemble ?? null,
    explanation: raw.explanation ?? null,
    model_version: raw.model_version ?? null,
    dataFreshness: "historical",
  };
}

/**
 * Full integration path: validate -> resolve symbol -> call ML -> normalise.
 */
export async function analyzeStock(symbolInput) {
  const symbol = normalizeSymbol(symbolInput);
  const raw = await requestPrediction(symbol);
  return normalizePrediction(raw);
}
