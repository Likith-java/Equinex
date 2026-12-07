import express from "express";
import { getYahooIndices } from "../services/yahooIndicesService.js";

const router = express.Router();

router.get("/", async (_req, res, next) => {
  try {
    res.set("Cache-Control", "public, max-age=30");
    res.json(await getYahooIndices());
  } catch (error) {
    next(error);
  }
});

export default router;
