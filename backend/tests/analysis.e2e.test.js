// End-to-end boundary test: Express analysis route -> adapter -> real FastAPI
// service. Requires the ML service on ML_SERVICE_URL (default 127.0.0.1:8000).
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import analysisRoutes from "../routes/analysisRoutes.js";

let server;
let base;

before(async () => {
  process.env.ML_SERVICE_URL = process.env.ML_SERVICE_URL || "http://127.0.0.1:8000";
  const app = express();
  app.use(express.json({ limit: "16kb" }));
  app.use("/api/analysis", analysisRoutes);
  app.use((error, _req, res, _next) => {
    const status = Number.isInteger(error.status) ? error.status : 500;
    res.status(status).json({ success: false, data: null, error: "Request could not be completed." });
  });
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

async function post(body) {
  const response = await fetch(`${base}/api/analysis`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

test("ML service is reachable and its models are loaded", async () => {
  const response = await fetch(`${process.env.ML_SERVICE_URL}/health`);
  assert.equal(response.status, 200);
  const health = await response.json();
  assert.equal(health.ready, true);
  assert.equal(health.model_loaded, true);
});

test("POST /api/analysis returns a normalized real prediction for RELIANCE", async () => {
  const { status, body } = await post({ symbol: "RELIANCE" });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.success, true);
  assert.equal(body.data.symbol, "RELIANCE.NS");
  assert.ok(["BUY", "SELL", "HOLD"].includes(body.data.trend));
  assert.ok(["UP", "DOWN", "SIDEWAYS"].includes(body.data.modelTrend));
  assert.ok(["Low", "Medium", "High"].includes(body.data.risk));
  assert.ok(["LOW", "MEDIUM", "HIGH"].includes(body.data.modelRisk));
  assert.equal(typeof body.data.confidence, "number");
  assert.ok(body.data.confidence >= 0 && body.data.confidence <= 100);
  assert.ok(body.data.indicators);
  assert.ok(body.data.model_predictions);
  assert.ok(body.data.ensemble);
  assert.ok(body.data.explanation);
  assert.ok(body.data.model_version);
  assert.equal(body.data.dataFreshness, "historical");
});

test("POST /api/analysis accepts an already suffixed symbol", async () => {
  const { status, body } = await post({ symbol: "RELIANCE.NS" });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.data.symbol, "RELIANCE.NS");
});

test("POST /api/analysis rejects an unsupported symbol with 422", async () => {
  const { status, body } = await post({ symbol: "THISISNOTASTOCK" });
  assert.equal(status, 422, JSON.stringify(body));
  assert.equal(body.success, false);
  assert.equal(body.code, "UNSUPPORTED_SYMBOL");
});

test("POST /api/analysis rejects an empty symbol with 400", async () => {
  const { status, body } = await post({ symbol: "" });
  assert.equal(status, 400, JSON.stringify(body));
  assert.equal(body.code, "INVALID_SYMBOL");
});
