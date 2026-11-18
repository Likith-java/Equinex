import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as protobuf from "protobufjs";
import WebSocket, { WebSocketServer } from "ws";
import { getInstrumentMaster, getMarketFeedAccessToken, getMarketFeedAuthorizationUrl } from "./upstoxService.js";

const protoPath = fileURLToPath(new URL("../protos/MarketDataFeedV3.proto", import.meta.url));
const { root } = protobuf.parse(readFileSync(protoPath, "utf8"), { keepCase: true });
const FeedResponse = root.lookupType("com.upstox.marketdatafeederv3udapi.rpc.proto.FeedResponse");
const clients = new Map();
const tickets = new Map();
const maximumKeysPerClient = 100;
const maximumKeysTotal = 2000;
let server;
let marketFeed;
let upstreamKeys = new Set();
let retryTimer;
let reconnectDelay = 1000;
let connecting = false;

export function issueMarketSocketTicket(userId) {
  const ticket = crypto.randomBytes(32).toString("hex");
  tickets.set(ticket, { userId, expiresAt: Date.now() + 30_000 });
  return ticket;
}

function sendTo(client, message) {
  if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify(message));
}

function desiredKeys() {
  const result = new Set();
  for (const keys of clients.values()) for (const key of keys) result.add(key);
  return result;
}

function sendFeedRequest(method, keys) {
  if (!marketFeed || marketFeed.readyState !== WebSocket.OPEN || !keys.length) return;
  const payload = { guid: crypto.randomUUID(), method, data: { mode: "full", instrumentKeys: keys } };
  marketFeed.send(Buffer.from(JSON.stringify(payload)), { binary: true });
}

async function connectFeed() {
  if (connecting || marketFeed || clients.size === 0) return;
  connecting = true;
  try {
    const token = getMarketFeedAccessToken();
    const feedUrl = await getMarketFeedAuthorizationUrl();
    if (clients.size === 0) return;
    const ws = new WebSocket(feedUrl, { headers: { Authorization: `Bearer ${token}` }, followRedirects: true, handshakeTimeout: 10_000 });
    marketFeed = ws;
    ws.on("open", () => {
      reconnectDelay = 1000;
      const keys = [...desiredKeys()];
      upstreamKeys = new Set(keys);
      sendFeedRequest("sub", keys);
      for (const client of clients.keys()) sendTo(client, { type: "status", connected: true });
    });
    ws.on("message", (data) => {
      try {
        const decoded = FeedResponse.decode(data);
        const event = FeedResponse.toObject(decoded, { longs: Number, enums: String, defaults: true, oneofs: true });
        for (const [client, keys] of clients) {
          const feeds = Object.fromEntries(Object.entries(event.feeds || {}).filter(([key]) => keys.has(key)));
          if (Object.keys(feeds).length) sendTo(client, { type: "marketData", currentTs: event.currentTs, feeds });
        }
      } catch (error) {
        console.error("[Upstox] Could not decode a market feed message:", error.message);
      }
    });
    ws.on("error", (error) => console.error("[Upstox] Market feed socket error:", error.message));
    ws.on("close", () => {
      if (marketFeed === ws) marketFeed = null;
      upstreamKeys.clear();
      for (const client of clients.keys()) sendTo(client, { type: "status", connected: false });
      if (clients.size && !retryTimer) {
        retryTimer = setTimeout(() => { retryTimer = null; connectFeed().catch((error) => console.error("[Upstox] Reconnect failed:", error.message)); }, reconnectDelay);
        reconnectDelay = Math.min(reconnectDelay * 2, 30_000);
      }
    });
  } catch (error) {
    for (const client of clients.keys()) {
      sendTo(client, { type: "error", message: error.message, code: error.code || "UPSTOX_STREAM_UNAVAILABLE" });
      client.close(1011, "Market stream unavailable");
    }
  } finally {
    connecting = false;
  }
}

async function updateClientSubscriptions(client, message) {
  const requested = message?.instrumentKeys;
  if (!Array.isArray(requested)) throw new Error("Send instrumentKeys as an array.");
  const keys = [...new Set(requested.map((key) => String(key).trim()))];
  if (keys.length > maximumKeysPerClient) throw new Error(`Subscribe to at most ${maximumKeysPerClient} instruments at a time.`);
  const master = await getInstrumentMaster();
  const validKeys = new Set(master.filter((item) => ["NSE_EQ", "BSE_EQ", "NSE_INDEX", "BSE_INDEX"].includes(item.segment)).map((item) => item.instrument_key));
  if (keys.some((key) => !validKeys.has(key))) throw new Error("One or more instrument keys are not in the current Upstox instrument master.");
  const previous = clients.get(client) || new Set();
  clients.set(client, new Set(keys));
  const desired = desiredKeys();
  if (desired.size > maximumKeysTotal) {
    clients.set(client, previous);
    throw new Error(`The shared market stream reached its ${maximumKeysTotal} instrument limit.`);
  }
  if (!marketFeed) return connectFeed();
  const additions = [...desired].filter((key) => !upstreamKeys.has(key));
  const removals = [...upstreamKeys].filter((key) => !desired.has(key));
  if (additions.length) { sendFeedRequest("sub", additions); additions.forEach((key) => upstreamKeys.add(key)); }
  if (removals.length) { sendFeedRequest("unsub", removals); removals.forEach((key) => upstreamKeys.delete(key)); }
}

export function attachMarketSocketService(httpServer) {
  server = httpServer;
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url, "http://localhost");
    if (url.pathname !== "/api/market/stream") return socket.destroy();
    const ticket = url.searchParams.get("ticket") || "";
    const record = tickets.get(ticket);
    tickets.delete(ticket);
    if (!record || record.expiresAt < Date.now()) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      return socket.destroy();
    }
    wss.handleUpgrade(request, socket, head, (client) => wss.emit("connection", client, request));
  });
  wss.on("connection", (client) => {
    clients.set(client, new Set());
    sendTo(client, { type: "status", connected: Boolean(marketFeed) });
    client.on("message", (data) => {
      try { updateClientSubscriptions(client, JSON.parse(data.toString())).catch((error) => sendTo(client, { type: "error", message: error.message })); }
      catch { sendTo(client, { type: "error", message: "Invalid subscription message." }); }
    });
    client.on("close", () => {
      clients.delete(client);
      const desired = desiredKeys();
      const removals = [...upstreamKeys].filter((key) => !desired.has(key));
      if (removals.length) { sendFeedRequest("unsub", removals); removals.forEach((key) => upstreamKeys.delete(key)); }
      if (clients.size === 0) {
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = null;
        marketFeed?.close();
        marketFeed = null;
      }
    });
  });
  setInterval(() => {
    for (const [ticket, record] of tickets) if (record.expiresAt <= Date.now()) tickets.delete(ticket);
  }, 30_000).unref();
}
