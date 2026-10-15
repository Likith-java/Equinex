import { readUserJSON, writeUserJSON, removeUserKey } from "./auth";

// Analysis history is kept for 30 days (it used to be much shorter).
export const HISTORY_RETENTION_DAYS = 30;
const MAX_RECORDS = 500;
const KEY = "equinex-analysis-history";
const DAY_MS = 24 * 60 * 60 * 1000;

export const isExpired = (timestamp, now = Date.now()) =>
  now - new Date(timestamp).getTime() > HISTORY_RETENTION_DAYS * DAY_MS;

export const daysLeft = (timestamp, now = Date.now()) =>
  Math.max(
    0,
    Math.ceil(
      (new Date(timestamp).getTime() + HISTORY_RETENTION_DAYS * DAY_MS - now) / DAY_MS
    )
  );

// Reads this user's history, drops anything older than 30 days and saves the clean list.
export function readHistory() {
  const saved = readUserJSON(KEY, []);
  const list = Array.isArray(saved) ? saved : [];
  const fresh = list.filter((item) => item?.timestamp && !isExpired(item.timestamp));
  if (fresh.length !== list.length) writeUserJSON(KEY, fresh);
  return fresh.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
}

export function addHistoryRecord(record) {
  const entry = {
    ...record,
    id:
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp: new Date().toISOString(),
  };
  writeUserJSON(KEY, [entry, ...readHistory()].slice(0, MAX_RECORDS));
  return entry;
}

export const clearHistory = () => removeUserKey(KEY);
