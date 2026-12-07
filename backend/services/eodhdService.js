// Backwards-compatible exports for older imports. All market data now comes from Upstox.
import { getHistoricalCandles, getStockQuote, searchInstruments } from "./upstoxService.js";

export { getStockQuote };
export const searchStocks = searchInstruments;
export async function getStockHistory(symbol, from, to) {
  const span = Math.max(1, (Date.parse(to) - Date.parse(from)) / 86_400_000);
  const period = span <= 1 ? "1D" : span <= 8 ? "1W" : span <= 35 ? "1M" : span <= 100 ? "3M" : span <= 200 ? "6M" : span <= 500 ? "1Y" : "5Y";
  return getHistoricalCandles(symbol, period);
}
