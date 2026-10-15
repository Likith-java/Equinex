import { readUserJSON, writeUserJSON } from "./auth";

const KEY = "equinex-holdings";

// New accounts start with a small DEMO portfolio so the screens are not empty.
// Replace with GET /portfolio when the backend is ready.
const DEMO_HOLDINGS = [
  { symbol: "RELIANCE", quantity: 10, avgPrice: 2850 },
  { symbol: "TCS", quantity: 5, avgPrice: 4000 },
  { symbol: "INFY", quantity: 8, avgPrice: 1500 },
];

export function getHoldings() {
  const saved = readUserJSON(KEY, null);
  if (Array.isArray(saved)) return saved;
  writeUserJSON(KEY, DEMO_HOLDINGS);
  return DEMO_HOLDINGS;
}
