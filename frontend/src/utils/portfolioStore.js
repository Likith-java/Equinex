import { apiRequest } from "../services/apiClient";
import { getQuotes } from "../services/marketApi";

export async function getHoldings() {
  const payload = await apiRequest("/portfolio/holdings", { auth: true });
  const holdings = Array.isArray(payload.holdings) ? payload.holdings : [];
  let quotes = [];
  try { quotes = await getQuotes(holdings.map((holding) => holding.instrumentKey)); } catch { /* Keep persisted holdings visible without live prices. */ }
  const byInstrument = new Map(quotes.map((quote) => [quote.instrumentKey, quote]));
  return holdings.map((holding) => ({ ...holding, marketData: byInstrument.get(holding.instrumentKey) || null }));
}

export async function getTransactions() {
  const payload = await apiRequest("/portfolio/transactions", { auth: true });
  return Array.isArray(payload.transactions) ? payload.transactions : [];
}

export async function addHolding({ symbol, instrumentKey, quantity, price, transactionType = "BUY" }) {
  const payload = await apiRequest("/portfolio/transactions", {
    auth: true,
    method: "POST",
    body: JSON.stringify({ symbol, instrumentKey, quantity, price, transactionType }),
  });
  return payload;
}

export const removeHolding = (symbol) => {
  throw new Error(`Selling ${symbol} requires a quantity, price, and authenticated transaction.`);
};
