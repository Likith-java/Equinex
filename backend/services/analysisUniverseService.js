// Dataset-backed symbol list for the AI Analyzer.
//
// The autocomplete and "Try:" chips must only offer stocks the ML service can
// actually analyse.  The source of truth is the ML dataset: stock_universe.csv
// for ticker -> company metadata, intersected with the files in data/raw so a
// symbol is hidden if its historical CSV is missing.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_UNIVERSE_PATH = fileURLToPath(
  new URL("../../ml-service/data/stock_universe.csv", import.meta.url)
);
const DEFAULT_RAW_DIR = fileURLToPath(
  new URL("../../ml-service/data/raw", import.meta.url)
);

let cachedSymbols = null;

// Minimal RFC-4180-style line parser: handles quoted company names that
// contain commas and doubled quotes ("").
function parseCSVLine(line) {
  const cells = [];
  let current = "";
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"') {
      if (quoted && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === "," && !quoted) {
      cells.push(current.trim());
      current = "";
    } else {
      current += character;
    }
  }
  cells.push(current.trim());
  return cells;
}

// The UI and the user type bare tickers; the dataset stores yfinance symbols
// such as IDEA.NS. Strip the exchange suffix for display only.
export function toDisplaySymbol(symbol) {
  return String(symbol || "").trim().toUpperCase().replace(/\.[A-Z]{2,}$/, "");
}

/**
 * Return the dataset symbols as { symbol, company, exchange }, sorted by
 * ticker.  The result is cached: the universe changes only when the ML dataset
 * is regenerated, not per request.
 */
export function getDatasetSymbols() {
  if (cachedSymbols) return cachedSymbols;

  const universePath = process.env.ML_UNIVERSE_CSV || DEFAULT_UNIVERSE_PATH;
  const rawDir = process.env.ML_DATASET_RAW_DIR || DEFAULT_RAW_DIR;

  let contents;
  try {
    contents = readFileSync(universePath, "utf8");
  } catch (error) {
    console.warn(`[Analysis] ML universe not available at ${universePath}: ${error.message}`);
    cachedSymbols = [];
    return cachedSymbols;
  }

  const lines = contents.replace(/^\uFEFF/, "").split(/\r?\n/);
  const symbols = [];

  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    const [datasetSymbol, company, exchange] = parseCSVLine(line);
    if (!datasetSymbol) continue;

    // A prediction reads data/raw/<symbol>.csv. Never suggest a ticker that
    // has no data file, otherwise the analysis would fail with 422.
    if (!existsSync(join(rawDir, `${datasetSymbol}.csv`))) continue;

    const symbol = toDisplaySymbol(datasetSymbol);
    if (!symbol) continue;
    symbols.push({ symbol, company: company || symbol, exchange: exchange || "NSE" });
  }

  symbols.sort((a, b) => a.symbol.localeCompare(b.symbol));
  cachedSymbols = symbols;
  return cachedSymbols;
}

// Used by tests after changing the dataset or environment overrides.
export function resetDatasetSymbolsCache() {
  cachedSymbols = null;
}
