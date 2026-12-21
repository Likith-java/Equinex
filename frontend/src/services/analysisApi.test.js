// Tests the browser-side analysis API call with a mocked fetch. The browser
// never calls the FastAPI service directly; only /api/analysis is requested.
import test, { after } from "node:test";
import assert from "node:assert/strict";

globalThis.window = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
};

const ORIGINAL_FETCH = globalThis.fetch;
after(() => {
  globalThis.fetch = ORIGINAL_FETCH;
});

const { getAnalysis, getAnalysisSymbols } = await import("./marketApi.js");

const prediction = {
  symbol: "RELIANCE.NS",
  trend: "BUY",
  confidence: 45.28,
  risk: "Medium",
  modelTrend: "UP",
};

test("getAnalysisSymbols reads dataset symbols from the backend", async () => {
  const symbols = [{ symbol: "IDEA", company: "Vodafone Idea", exchange: "NSE" }];
  globalThis.fetch = async (url) => {
    assert.equal(url, "/api/analysis/symbols");
    return { ok: true, json: async () => ({ success: true, data: symbols, count: 1 }) };
  };
  assert.deepEqual(await getAnalysisSymbols(), symbols);
});

test("getAnalysis posts the normalized symbol to the Equinex backend only", async () => {
  let seen;
  globalThis.fetch = async (url, options) => {
    seen = { url, options };
    return { ok: true, json: async () => ({ success: true, data: prediction }) };
  };
  const result = await getAnalysis(" reliance ");
  assert.equal(seen.url, "/api/analysis");
  assert.equal(seen.options.method, "POST");
  assert.deepEqual(JSON.parse(seen.options.body), { symbol: "RELIANCE" });
  assert.deepEqual(result, prediction);
});

test("getAnalysis surfaces controlled backend errors with status and message", async () => {
  globalThis.fetch = async () => ({
    ok: false,
    status: 422,
    json: async () => ({
      success: false,
      data: null,
      error: "AI analysis is not available for this stock symbol in the current ML dataset.",
      code: "UNSUPPORTED_SYMBOL",
    }),
  });
  await assert.rejects(getAnalysis("NOPE"), (error) =>
    error.status === 422 && error.code === "UNSUPPORTED_SYMBOL" &&
    error.message.includes("not available for this stock symbol"));
});

test("getAnalysis returns raw payloads that do not use the success envelope", async () => {
  globalThis.fetch = async () => ({ ok: true, json: async () => prediction });
  assert.deepEqual(await getAnalysis("TCS"), prediction);
});
