import { useEffect, useState } from "react";
import { apiRequest } from "../services/apiClient";

const API_BASE = (import.meta.env?.VITE_API_BASE_URL || "").replace(/\/$/, "");

function readTick(feed, currentTs) {
  const details = feed?.ltpc || feed?.fullFeed?.marketFF?.ltpc || feed?.fullFeed?.indexFF?.ltpc || feed?.firstLevelWithGreeks?.ltpc;
  if (!details || !Number.isFinite(details.ltp)) return null;
  const previousClose = Number.isFinite(details.cp) ? details.cp : null;
  const change = previousClose !== null ? details.ltp - previousClose : null;
  return {
    price: details.ltp,
    prevClose: previousClose,
    change,
    changePercent: change !== null && previousClose !== 0 ? (change / previousClose) * 100 : null,
    asOf: Number.isFinite(Number(details.ltt)) && Number(details.ltt) > 0
      ? new Date(Number(details.ltt)).toISOString()
      : new Date(Number(currentTs) || Date.now()).toISOString(),
  };
}

export default function useMarketStream(instrumentKeys = [], enabled = true) {
  const [quotes, setQuotes] = useState({});
  const signature = [...new Set(instrumentKeys.filter(Boolean))].sort().join(",");

  useEffect(() => {
    const keys = signature ? signature.split(",") : [];
    if (!enabled || !keys.length) return undefined;
    let socket;
    let active = true;
    let reconnectTimer;
    let retries = 0;

    const connect = async () => {
      try {
        const { ticket } = await apiRequest("/market/stream-ticket", { auth: true, method: "POST" });
        if (!active) return;
        const url = new URL(`${API_BASE}/api/market/stream`, window.location.origin);
        url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
        url.searchParams.set("ticket", ticket);
        socket = new WebSocket(url.toString());
        socket.addEventListener("open", () => {
          retries = 0;
          socket.send(JSON.stringify({ instrumentKeys: keys }));
        });
        socket.addEventListener("message", (event) => {
          try {
            const payload = JSON.parse(event.data);
            if (payload.type === "error") { socket.close(); return; }
            if (payload.type !== "marketData") return;
            const update = {};
            for (const [key, feed] of Object.entries(payload.feeds || {})) {
              const quote = readTick(feed, payload.currentTs);
              if (quote) update[key] = quote;
            }
            if (Object.keys(update).length) setQuotes((current) => ({ ...current, ...update }));
          } catch { /* Ignore malformed feed events and keep the stream open. */ }
        });
        socket.addEventListener("close", () => {
          if (!active || retries >= 4) return;
          retries += 1;
          reconnectTimer = window.setTimeout(connect, Math.min(retries * 1500, 6000));
        });
      } catch {
        if (!active || retries >= 4) return;
        retries += 1;
        reconnectTimer = window.setTimeout(connect, Math.min(retries * 1500, 6000));
      }
    };

    connect();
    return () => {
      active = false;
      window.clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [enabled, signature]);

  return quotes;
}
