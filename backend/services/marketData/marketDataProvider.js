// Provider boundary used by controllers and portfolio valuation.
// Uses Upstox when authorized and connected, falling back to IndianAPI seamlessly.
import * as indianApi from "./indianApiService.js";
import * as upstox from "../upstoxService.js";

const isUpstoxActive = () => {
  try {
    return upstox.getMarketStatus().connected;
  } catch {
    return false;
  }
};

const provider = () => (isUpstoxActive() ? upstox : indianApi);

export const MarketDataError = indianApi.MarketDataError;
export const UpstoxError = upstox.UpstoxError;

export const getMarketIndices = (...args) => (isUpstoxActive() ? upstox : indianApi).getMarketIndices(...args);
export const getPopularStocks = (...args) => provider().getPopularStocks(...args);
export const getStockQuote = (...args) => provider().getStockQuote(...args);
export const searchInstruments = (...args) => provider().searchInstruments(...args);
export const getInstrumentQuotes = (...args) => provider().getInstrumentQuotes(...args);
export const resolveInstrument = (...args) => provider().resolveInstrument(...args);
export const getHistoricalCandles = (...args) => provider().getHistoricalCandles(...args);
export const getMovers = (...args) => provider().getMovers(...args);
export const getMostActive = (...args) => provider().getMostActive(...args);
export const getMarketStatus = () => (isUpstoxActive() ? upstox.getMarketStatus() : indianApi.getMarketStatus());
