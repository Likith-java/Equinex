// Verifies that AI Analyzer suggestions come from the ML dataset files, not
// from live market quotes or a hardcoded list.
import test from "node:test";
import assert from "node:assert/strict";
import {
  getDatasetSymbols,
  resetDatasetSymbolsCache,
  toDisplaySymbol,
} from "../services/analysisUniverseService.js";

test("dataset symbols are sorted, suffixed-free and backed by raw CSV files", () => {
  resetDatasetSymbolsCache();
  const symbols = getDatasetSymbols();

  assert.ok(symbols.length > 0, "dataset should contain analysable stocks");
  assert.deepEqual(symbols, [...symbols].sort((a, b) => a.symbol.localeCompare(b.symbol)));
  assert.ok(symbols.every((item) => !item.symbol.includes(".")));
  assert.ok(symbols.every((item) => item.company && item.exchange === "NSE"));

  for (const symbol of ["IDEA", "YESBANK", "TATAPOWER", "RELIANCE"]) {
    assert.ok(symbols.some((item) => item.symbol === symbol), `${symbol} should be available`);
  }
  // Not part of the 260-stock dataset: must never be offered as a suggestion.
  assert.ok(!symbols.some((item) => item.symbol === "PRISMOYO"));
  assert.ok(!symbols.some((item) => item.symbol === "PCJEWELLER"));
});

test("exchange suffixes are stripped only for display", () => {
  assert.equal(toDisplaySymbol("YESBANK.NS"), "YESBANK");
  assert.equal(toDisplaySymbol(" reliance "), "RELIANCE");
  assert.equal(toDisplaySymbol(""), "");
});
