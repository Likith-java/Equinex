// Backend server for Equinex stock trading platform
import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import connectDB from "./config/db.js";
import authRoutes from "./routes/authRoutes.js";
import marketRoutes from "./routes/marketRoutes.js";
import indicesRoutes from "./routes/indicesRoutes.js";
import portfolioRoutes from "./routes/portfolioRoutes.js";
import stockRoutes from "./routes/stockRoutes.js";
import analysisRoutes from "./routes/analysisRoutes.js";
import upstoxRoutes from "./routes/upstoxRoutes.js";
import noteRoutes from "./routes/notes.js";
import newsRoutes from "./routes/news.js";
import notificationRoutes from "./routes/notifications.js";
import eventRoutes from "./routes/events.js";
import { startReminders } from "./jobs/reminders.js";
import { MarketDataError } from "./services/marketData/marketDataProvider.js";
import { initializeUpstoxToken, UpstoxError } from "./services/upstoxService.js";
import { attachMarketSocketService } from "./services/marketSocketService.js";

// Resolve configuration beside this server file, whether it is launched from
// the backend directory or from the repository root.
dotenv.config({
  path: fileURLToPath(new URL("./.env", import.meta.url)),
  // In local development, prefer the backend's own .env over stale shell values.
  override: process.env.NODE_ENV !== "production",
});

const app = express();
const PORT = Number(process.env.PORT) || 5000;
const allowedOrigins = new Set([
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  // Extra ports in case Vite picks an alternate port during development
  "http://localhost:5174",
  "http://127.0.0.1:5174",
  "http://localhost:5175",
  "http://127.0.0.1:5175",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  ...(process.env.FRONTEND_ORIGIN || "").split(",").map((origin) => origin.trim()).filter(Boolean),
]);

app.disable("x-powered-by");
app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  });
  next();
});
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) return callback(null, true);
    return callback(new Error("Origin is not allowed by CORS."));
  },
  credentials: true,
}));
app.use(express.json({ limit: "16kb" }));

// A small in-memory limiter protects the unauthenticated credential endpoints.
const attempts = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_AUTH_ATTEMPTS = 30;
app.use("/api/auth", (req, res, next) => {
  if (req.method !== "POST" || !["/login", "/register"].includes(req.path)) return next();
  const now = Date.now();
  const key = req.ip;
  const entry = attempts.get(key);
  if (!entry || now - entry.startedAt >= WINDOW_MS) {
    attempts.set(key, { startedAt: now, count: 1 });
    return next();
  }
  if (entry.count >= MAX_AUTH_ATTEMPTS) {
    res.set("Retry-After", String(Math.ceil((WINDOW_MS - (now - entry.startedAt)) / 1000)));
    return res.status(429).json({ ok: false, message: "Too many authentication attempts. Please try again later." });
  }
  entry.count += 1;
  return next();
});
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of attempts) {
    if (now - entry.startedAt >= WINDOW_MS) attempts.delete(key);
  }
}, WINDOW_MS).unref();

app.use("/api/auth", authRoutes);
const marketRequests = new Map();
const MARKET_WINDOW_MS = 60_000;
const MAX_MARKET_REQUESTS = 120;
app.use("/api/market", (req, res, next) => {
  const now = Date.now();
  const key = req.ip;
  const entry = marketRequests.get(key);
  if (!entry || now - entry.startedAt >= MARKET_WINDOW_MS) {
    marketRequests.set(key, { startedAt: now, count: 1 });
    return next();
  }
  if (entry.count >= MAX_MARKET_REQUESTS) {
    res.set("Retry-After", String(Math.ceil((MARKET_WINDOW_MS - (now - entry.startedAt)) / 1000)));
    return res.status(429).json({ success: false, data: null, error: "Too many market-data requests. Please retry shortly.", status: "unavailable" });
  }
  entry.count += 1;
  return next();
});
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of marketRequests) {
    if (now - entry.startedAt >= MARKET_WINDOW_MS) marketRequests.delete(key);
  }
}, MARKET_WINDOW_MS).unref();
app.use("/api/market", marketRoutes);
app.use("/api/indices", indicesRoutes);
app.use("/api/portfolio", portfolioRoutes);
app.use("/api/stocks", stockRoutes);
app.use("/api/analysis", analysisRoutes);
app.use("/api/upstox", upstoxRoutes);
app.use("/api/notes", noteRoutes);
app.use("/api/news", newsRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/events", eventRoutes);

app.get("/api/health", (_req, res) => {
  const states = { 0: "disconnected", 1: "connected", 2: "connecting", 3: "disconnecting" };
  const database = states[mongoose.connection.readyState] || "unknown";
  const ready = database === "connected";
  return res.status(ready ? 200 : 503).json({
    status: ready ? "ok" : "degraded",
    service: "Equinex Backend API",
    database,
    timestamp: new Date().toISOString(),
  });
});

app.get("/", (_req, res) => res.json({
  message: "Equinex Stock Trading Platform Backend API is running.",
  endpoints: {
    health: "/api/health",
    register: "POST /api/auth/register",
    login: "POST /api/auth/login",
    profile: "GET /api/auth/profile",
  },
}));

app.use((req, res) => req.originalUrl.startsWith("/api/market")
  ? res.status(404).json({ success: false, data: null, error: "Market data endpoint not found.", status: "unavailable" })
  : res.status(404).json({ ok: false, message: "Endpoint not found." }));
app.use((error, req, res, _next) => {
  const marketRequest = req.originalUrl.startsWith("/api/market");
  if (error instanceof MarketDataError) {
    return res.status(error.status).json(marketRequest
      ? { success: false, data: null, error: error.message, code: error.code, status: "unavailable" }
      : { ok: false, code: error.code, message: error.message });
  }
  if (error instanceof UpstoxError) {
    return res.status(error.status).json(marketRequest
      ? { success: false, data: null, error: error.message, code: error.code, status: "unavailable" }
      : { ok: false, code: error.code, message: error.message });
  }
  if (Number.isInteger(error.status) && error.status >= 400 && error.status < 500) {
    return res.status(error.status).json(marketRequest
      ? { success: false, data: null, error: error.message, status: "unavailable" }
      : { ok: false, message: error.message });
  }
  if (error.message === "Origin is not allowed by CORS.") {
    return res.status(403).json({ ok: false, message: "This frontend origin is not allowed." });
  }
  if (error.type === "entity.too.large") {
    return res.status(413).json({ ok: false, message: "Request body is too large." });
  }
  console.error("Request error:", error.message);
  return res.status(500).json(marketRequest
    ? { success: false, data: null, error: "Market data unavailable.", status: "unavailable" }
    : { ok: false, message: "An internal server error occurred." });
});

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error("[Config] JWT_SECRET is missing or too short (minimum 32 characters).");
}
if (!process.env.INDIANAPI_KEY?.trim()) console.warn("[Config] Market data API is not configured. Add INDIANAPI_KEY to backend/.env.");
async function startServer() {
  await connectDB();
  startReminders();
  await initializeUpstoxToken();
  const server = createServer(app);
  attachMarketSocketService(server);

  // Graceful listen with retry for watcher / hot-reload environments.
  // On Windows, node --watch spawns the replacement process before the previous
  // process has finished releasing port 5000. Retrying with a short backoff allows
  // the dying process to exit without crashing node --watch.
  const listenWithRetry = (retriesLeft = 10, delayMs = 300) => {
    const onError = (error) => {
      server.removeListener("listening", onListening);
      if (error.code === "EADDRINUSE" && retriesLeft > 0) {
        console.warn(`[Server] Port ${PORT} busy, waiting for watcher restart to release port (${retriesLeft} retries left)...`);
        setTimeout(() => listenWithRetry(retriesLeft - 1, delayMs), delayMs);
      } else {
        if (error.code === "EADDRINUSE") {
          console.error(`[Server] Port ${PORT} is already in use. Stop any process already on port ${PORT} and try again.`);
        } else {
          console.error("[Server] Server error:", error.message || error);
        }
        process.exit(1);
      }
    };
    const onListening = () => {
      server.removeListener("error", onError);
      console.log(`[Server] Equinex API listening on http://localhost:${PORT}`);
    };

    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(PORT, "0.0.0.0");
  };

  listenWithRetry();

  // Graceful shutdown — called by SIGTERM (node --watch restart) and SIGINT (Ctrl-C).
  // We MUST call process.exit() after closing so the port is freed before the
  // watcher spawns the next instance; without it the process idles and keeps the
  // port bound, causing EADDRINUSE on every hot-reload.
  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[Server] ${signal} received — shutting down gracefully.`);
    server.close(() => {
      mongoose.connection
        .close(false)
        .catch(() => {})
        .finally(() => process.exit(0));
    });
    // Safety net: if the server doesn't close in 5 s, force-exit.
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT",  () => shutdown("SIGINT"));
}

startServer().catch((error) => {
  console.error("[Server] Startup failed:", error?.stack || error?.message || error);
  process.exit(1);
});
