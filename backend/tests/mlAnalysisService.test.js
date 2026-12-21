// Deterministic adapter tests. The ML service is mocked so these tests run
// without Python, model artifacts or network access.
import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeStock,
  normalizeSymbol,
  normalizePrediction,
  MLServiceError,
} from "../services/mlAnalysisService.js";

const ORIGINAL_FETCH = globalThis.fetch;
const ORIGINAL_ENV = {
  ML_SERVICE_URL: process.env.ML_SERVICE_URL,
  ML_SERVICE_TIMEOUT_MS: process.env.ML_SERVICE_TIMEOUT_MS,
  ML_SYMBOL_SUFFIX: process.env.ML_SYMBOL_SUFFIX,
};

function setEnv() {
  process.env.ML_SERVICE_URL = "http://ml.invalid:8000";
  process.env.ML_SERVICE_TIMEOUT_MS = "8000";
  delete process.env.ML_SYMBOL_SUFFIX;
}

function restoreEnv() {
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function respond(status, payload) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload };
}

function fullPrediction(overrides = {}) {
  return {
    symbol: "RELIANCE.NS",
    trend: "UP",
    confidence: 0.8734,
    risk: "MEDIUM",
    indicators: { rsi: 61.2, sma: 100.5 },
    model_predictions: { cnn: { trend: "UP", confidence: 0.9 } },
    ensemble: { trend: "UP", confidence: 0.8734, weights: [1 / 3, 1 / 3, 1 / 3] },
    explanation: { summary: "Positive momentum", supporting_factors: ["RSI"] },
    model_version: "v1.0",
    ...overrides,
  };
}

test("normalizeSymbol: adds the NSE suffix once for a bare ticker", () => {
  setEnv();
  assert.equal(normalizeSymbol("RELIANCE"), "RELIANCE.NS");
  assert.equal(normalizeSymbol(" tcs "), "TCS.NS");
  assert.equal(normalizeSymbol("infy"), "INFY.NS");
});

test("normalizeSymbol: leaves an already suffixed symbol untouched", () => {
  setEnv();
  assert.equal(normalizeSymbol("RELIANCE.NS"), "RELIANCE.NS");
  assert.equal(normalizeSymbol("tcs.ns"), "TCS.NS");
});

test("normalizeSymbol: rejects empty, malformed and traversal symbols", () => {
  setEnv();
  for (const bad of ["", "   ", null, undefined, "../etc", "REL..IANCE", "RELIANCE!"]) {
    assert.throws(() => normalizeSymbol(bad), (error) => error instanceof MLServiceError && error.status === 400);
  }
});

test("analyzeStock: resolves symbol, calls /predict, maps fields and preserves model output", async () => {
  setEnv();
  let seen;
  globalThis.fetch = async (url, options) => {
    seen = { url, options };
    return respond(200, fullPrediction());
  };
  try {
    const result = await analyzeStock("RELIANCE");
    assert.equal(seen.url, "http://ml.invalid:8000/predict");
    assert.equal(seen.options.method, "POST");
    assert.deepEqual(JSON.parse(seen.options.body), { symbol: "RELIANCE.NS" });

    assert.equal(result.trend, "BUY");
    assert.equal(result.confidence, 87.34);
    assert.equal(result.risk, "Medium");
    assert.equal(result.modelTrend, "UP");
    assert.equal(result.modelConfidence, 0.8734);
    assert.equal(result.modelRisk, "MEDIUM");
    assert.deepEqual(result.indicators, { rsi: 61.2, sma: 100.5 });
    assert.deepEqual(result.model_predictions, fullPrediction().model_predictions);
    assert.deepEqual(result.ensemble, fullPrediction().ensemble);
    assert.deepEqual(result.explanation, fullPrediction().explanation);
    assert.equal(result.model_version, "v1.0");
    assert.equal(result.dataFreshness, "historical");
  } finally {
    globalThis.fetch = ORIGINAL_FETCH;
    restoreEnv();
  }
});

test("trend mapping: UP/DOWN/SIDEWAYS -> BUY/SELL/HOLD", () => {
  setEnv();
  assert.equal(normalizePrediction(fullPrediction({ trend: "UP" })).trend, "BUY");
  assert.equal(normalizePrediction(fullPrediction({ trend: "DOWN" })).trend, "SELL");
  assert.equal(normalizePrediction(fullPrediction({ trend: "SIDEWAYS" })).trend, "HOLD");
});

test("risk mapping: LOW/MEDIUM/HIGH -> Low/Medium/High", () => {
  setEnv();
  assert.equal(normalizePrediction(fullPrediction({ risk: "LOW" })).risk, "Low");
  assert.equal(normalizePrediction(fullPrediction({ risk: "MEDIUM" })).risk, "Medium");
  assert.equal(normalizePrediction(fullPrediction({ risk: "HIGH" })).risk, "High");
});

test("confidence is multiplied by 100 exactly once", () => {
  setEnv();
  assert.equal(normalizePrediction(fullPrediction({ confidence: 0.5 })).confidence, 50);
  assert.equal(normalizePrediction(fullPrediction({ confidence: 0.8734 })).confidence, 87.34);
  assert.equal(normalizePrediction(fullPrediction({ confidence: 1 })).confidence, 100);
  assert.throws(() => normalizePrediction(fullPrediction({ confidence: "abc" })), MLServiceError);
});

test("optional model fields may be missing without crashing normalization", () => {
  setEnv();
  const result = normalizePrediction({ trend: "SIDEWAYS", confidence: 0.4, risk: "LOW" });
  assert.equal(result.trend, "HOLD");
  assert.equal(result.risk, "Low");
  assert.equal(result.confidence, 40);
  assert.equal(result.indicators, null);
  assert.equal(result.explanation, null);
});

test("unsupported symbol: upstream 422 invalid_symbol -> controlled 422", async () => {
  setEnv();
  globalThis.fetch = async () => respond(422, { error: "invalid_symbol", message: "No data" });
  try {
    await assert.rejects(analyzeStock("NOPE"), (error) =>
      error instanceof MLServiceError && error.status === 422 && error.code === "UNSUPPORTED_SYMBOL");
  } finally {
    globalThis.fetch = ORIGINAL_FETCH;
    restoreEnv();
  }
});

test("insufficient data: upstream 422 insufficient_data -> controlled 422", async () => {
  setEnv();
  globalThis.fetch = async () => respond(422, { error: "insufficient_data", message: "Too few rows" });
  try {
    await assert.rejects(analyzeStock("SHORT"), (error) =>
      error instanceof MLServiceError && error.status === 422 && error.code === "INSUFFICIENT_DATA");
  } finally {
    globalThis.fetch = ORIGINAL_FETCH;
    restoreEnv();
  }
});

test("validation error: upstream 422 validation_error -> controlled 400", async () => {
  setEnv();
  globalThis.fetch = async () => respond(422, { error: "validation_error", message: "Bad body" });
  try {
    await assert.rejects(analyzeStock("RELIANCE"), (error) =>
      error instanceof MLServiceError && error.status === 400 && error.code === "INVALID_SYMBOL");
  } finally {
    globalThis.fetch = ORIGINAL_FETCH;
    restoreEnv();
  }
});

test("ML not ready: upstream 503 -> controlled 503", async () => {
  setEnv();
  globalThis.fetch = async () => respond(503, { error: "model_not_ready", message: "Loading" });
  try {
    await assert.rejects(analyzeStock("RELIANCE"), (error) =>
      error instanceof MLServiceError && error.status === 503 && error.code === "MODEL_NOT_READY");
  } finally {
    globalThis.fetch = ORIGINAL_FETCH;
    restoreEnv();
  }
});

test("data provider failure: upstream 502 -> controlled 502", async () => {
  setEnv();
  globalThis.fetch = async () => respond(502, { error: "data_provider_failure", message: "CSV read failed" });
  try {
    await assert.rejects(analyzeStock("RELIANCE"), (error) =>
      error instanceof MLServiceError && error.status === 502 && error.code === "ML_DATA_ERROR");
  } finally {
    globalThis.fetch = ORIGINAL_FETCH;
    restoreEnv();
  }
});

test("unexpected upstream 500 -> generic safe 502, no message leakage", async () => {
  setEnv();
  globalThis.fetch = async () => respond(500, { error: "internal_error", message: "Traceback /secret/path" });
  try {
    await assert.rejects(analyzeStock("RELIANCE"), (error) =>
      error instanceof MLServiceError && error.status === 502 && error.code === "INFERENCE_FAILED" &&
      !error.message.includes("/secret/path"));
  } finally {
    globalThis.fetch = ORIGINAL_FETCH;
    restoreEnv();
  }
});

test("ML unavailable: connection failure -> controlled 503", async () => {
  setEnv();
  globalThis.fetch = async () => { throw new TypeError("fetch failed"); };
  try {
    await assert.rejects(analyzeStock("RELIANCE"), (error) =>
      error instanceof MLServiceError && error.status === 503 && error.code === "ML_UNAVAILABLE");
  } finally {
    globalThis.fetch = ORIGINAL_FETCH;
    restoreEnv();
  }
});

test("ML timeout: aborted request -> controlled 504", async () => {
  setEnv();
  globalThis.fetch = async () => {
    const error = new Error("aborted");
    error.name = "AbortError";
    throw error;
  };
  try {
    await assert.rejects(analyzeStock("RELIANCE"), (error) =>
      error instanceof MLServiceError && error.status === 504 && error.code === "ML_TIMEOUT");
  } finally {
    globalThis.fetch = ORIGINAL_FETCH;
    restoreEnv();
  }
});

test("invalid upstream payload -> controlled 502", async () => {
  setEnv();
  globalThis.fetch = async () => respond(200, "not-an-object");
  try {
    await assert.rejects(analyzeStock("RELIANCE"), (error) =>
      error instanceof MLServiceError && error.status === 502 && error.code === "ML_BAD_RESPONSE");
  } finally {
    globalThis.fetch = ORIGINAL_FETCH;
    restoreEnv();
  }
});
