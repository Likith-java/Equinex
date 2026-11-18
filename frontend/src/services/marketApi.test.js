import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeLiveIndices,
  PRIMARY_MARKET_INDEX_NAMES,
} from "./marketApi.js";

test("live index normalization preserves primary indices and available additional indices", () => {
  const indices = normalizeLiveIndices([
    {
      name: "NIFTY 50",
      value: 25000,
      prevClose: 24800,
      trend: [24700, 24900, 25000],
      asOf: "2026-11-15T10:00:00Z",
    },
    { name: "BANK NIFTY", value: 54000, changePercent: -0.5 },
    { name: "NIFTY NEXT 50", value: 72000, change: 300, prevClose: 71700 },
    { name: "UNAVAILABLE INDEX", value: null },
  ]);

  assert.deepEqual(indices.map((index) => index.name), [
    ...PRIMARY_MARKET_INDEX_NAMES,
    "NIFTY NEXT 50",
  ]);
  assert.equal(indices[0].changePercent, (200 / 24800) * 100);
  assert.deepEqual(indices[0].trend, [24700, 24900, 25000]);
  assert.equal(indices[2].changePercent, -0.5);
  assert.equal(indices[3].changePercent, (300 / 71700) * 100);
  assert.equal(indices[1].trend.length, 0);
  assert.ok(!indices.some((index) => index.name === "UNAVAILABLE INDEX"));
});

test("missing live index values remain unavailable instead of receiving fallback prices", () => {
  const indices = normalizeLiveIndices([]);

  assert.deepEqual(indices.map((index) => index.name), PRIMARY_MARKET_INDEX_NAMES);
  assert.ok(indices.every((index) => index.value === null && index.changePercent === null));
  assert.ok(indices.every((index) => index.trend.length === 0));
});

test("market indices response envelope maps symbols and provider timestamps", () => {
  const indices = normalizeLiveIndices({
    success: true,
    data: [
      {
        symbol: "NIFTY 50",
        value: 25000,
        change: 125,
        changePercent: 0.5,
        lastUpdated: "2026-11-15T10:00:00Z",
      },
      {
        symbol: "SENSEX",
        value: 82000,
        change: -200,
        changePercent: -0.24,
        lastUpdated: "2026-11-15T10:00:00Z",
      },
    ],
  });

  assert.deepEqual(indices.slice(0, 2).map((index) => index.name), ["NIFTY 50", "SENSEX"]);
  assert.equal(indices[0].change, 125);
  assert.equal(indices[0].changePercent, 0.5);
  assert.equal(indices[0].asOf, "2026-11-15T10:00:00.000Z");
  assert.equal(indices[1].change, -200);
  assert.equal(indices[2].value, null);
});

test("failed market indices response is not treated as quotes", () => {
  const indices = normalizeLiveIndices({
    success: false,
    data: [{ symbol: "NIFTY 50", value: 25000 }],
  });

  assert.deepEqual(indices.map((index) => index.name), PRIMARY_MARKET_INDEX_NAMES);
  assert.ok(indices.every((index) => index.value === null));
});
