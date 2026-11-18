import { readUserJSON, writeUserJSON } from "./auth";

const KEY = "equinex-watchlist";

export function getWatchlist() {
  const saved = readUserJSON(KEY, []);
  if (!Array.isArray(saved)) return [];
  return [...new Set(saved
    .filter((symbol) => typeof symbol === "string")
    .map((symbol) => symbol.trim().toUpperCase())
    .filter(Boolean))];
}

export function addToWatchlist(symbol) {
  const key = String(symbol || "").trim().toUpperCase();
  const watchlist = getWatchlist();
  if (!key || watchlist.includes(key)) return watchlist;
  const next = [...watchlist, key];
  writeUserJSON(KEY, next);
  return next;
}

export function removeFromWatchlist(symbol) {
  const key = String(symbol || "").trim().toUpperCase();
  const next = getWatchlist().filter((item) => item !== key);
  writeUserJSON(KEY, next);
  return next;
}
