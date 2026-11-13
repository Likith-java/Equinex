import { readUserJSON, writeUserJSON } from "./auth";

const KEY = "equinex-holdings";

// New accounts start with an empty portfolio.

export function getHoldings() {
  const saved = readUserJSON(KEY, null);
  return Array.isArray(saved) ? saved : [];
}

const round2 = (n) => Math.round(n * 100) / 100;

// Adds shares to the user's portfolio. Buying a stock that is already held
// merges into one row and recalculates the weighted-average buy price.
export function addHolding({ symbol, quantity, avgPrice }) {
  const key = String(symbol || "").trim().toUpperCase();
  const holdings = getHoldings();
  const existing = holdings.find((holding) => holding.symbol === key);

  const next = existing
    ? holdings.map((holding) => {
        if (holding.symbol !== key) return holding;
        const totalQty = holding.quantity + quantity;
        const blendedAvg =
          (holding.quantity * holding.avgPrice + quantity * avgPrice) / totalQty;
        return { ...holding, quantity: totalQty, avgPrice: round2(blendedAvg) };
      })
    : [...holdings, { symbol: key, quantity, avgPrice: round2(avgPrice) }];

  writeUserJSON(KEY, next);
  return next;
}

export function removeHolding(symbol) {
  const next = getHoldings().filter((holding) => holding.symbol !== symbol);
  writeUserJSON(KEY, next);
  return next;
}
