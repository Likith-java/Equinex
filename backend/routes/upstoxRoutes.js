import crypto from "node:crypto";
import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { createUpstoxAuthorization, exchangeUpstoxCode, getPopularStocks, getUpstoxStatus, searchInstruments } from "../services/upstoxService.js";

const router = express.Router();
const pendingStates = new Map();

router.get("/status", (_req, res) => res.json(getUpstoxStatus()));
const marketData = (load) => async (req, res) => {
  try {
    res.json({ success: true, data: await load(req), status: "available" });
  } catch (error) {
    res.status(error.status || 502).json({
      success: false,
      data: null,
      error: error.message || "Upstox stock data is unavailable.",
      code: error.code || "UPSTOX_UNAVAILABLE",
      status: "unavailable",
    });
  }
};

router.get("/market/stocks", marketData(() => getPopularStocks()));
router.get("/market/search", marketData((req) => searchInstruments(req.query.q)));
router.post("/connect", protect, (req, res, next) => {
  try {
    const state = crypto.randomBytes(24).toString("hex");
    pendingStates.set(state, { userId: String(req.user._id), expiresAt: Date.now() + 5 * 60_000 });
    res.json({ authorizationUrl: createUpstoxAuthorization(state) });
  } catch (error) { next(error); }
});
router.get("/callback", async (req, res) => {
  const state = String(req.query.state || "");
  const pending = pendingStates.get(state);
  pendingStates.delete(state);
  const origin = (process.env.FRONTEND_ORIGIN || "http://localhost:5173").split(",")[0].trim();
  if (!pending || pending.expiresAt < Date.now()) return res.redirect(`${origin}/settings?upstox=state_error`);
  if (req.query.error || !req.query.code) return res.redirect(`${origin}/settings?upstox=authorization_error`);
  try {
    await exchangeUpstoxCode(String(req.query.code));
    return res.redirect(`${origin}/settings?upstox=connected`);
  } catch (error) {
    console.error("[Upstox] OAuth callback failed:", error.code || error.message);
    return res.redirect(`${origin}/settings?upstox=connection_error`);
  }
});

setInterval(() => {
  for (const [state, record] of pendingStates) if (record.expiresAt <= Date.now()) pendingStates.delete(state);
}, 60_000).unref();

export default router;
