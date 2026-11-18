import mongoose from "mongoose";
import Holding from "../models/Holding.js";
import Transaction from "../models/Transaction.js";
import { verifyPortfolioInstrument } from "./marketController.js";

const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const round2 = (value) => Math.round(value * 100) / 100;

export const getHoldings = asyncRoute(async (req, res) => {
  const holdings = await Holding.find({ userId: req.user._id }).sort({ symbol: 1 }).lean();
  res.json({ holdings });
});

export const getTransactions = asyncRoute(async (req, res) => {
  const transactions = await Transaction.find({ userId: req.user._id }).sort({ timestamp: -1 }).limit(100).lean();
  res.json({ transactions });
});

export const createTransaction = asyncRoute(async (req, res) => {
  const symbol = String(req.body?.symbol || "").trim().toUpperCase();
  const transactionType = String(req.body?.transactionType || "").toUpperCase();
  const quantity = Number(req.body?.quantity);
  const price = Number(req.body?.price);

  if (!symbol || !["BUY", "SELL"].includes(transactionType)) {
    return res.status(400).json({ ok: false, message: "Choose a stock and a BUY or SELL transaction." });
  }
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1_000_000) {
    return res.status(400).json({ ok: false, message: "Quantity must be a whole number between 1 and 1,000,000." });
  }
  if (!Number.isFinite(price) || price <= 0 || price > 100_000_000) {
    return res.status(400).json({ ok: false, message: "Enter a valid price greater than zero." });
  }

  const instrument = await verifyPortfolioInstrument(symbol, String(req.body?.instrumentKey || ""));
  const userId = req.user._id;
  const instrumentKey = instrument.instrument_key;
  const session = await mongoose.startSession();
  let savedTransaction;
  let updatedHolding;
  try {
    await session.withTransaction(async () => {
      const holding = await Holding.findOne({ userId, instrumentKey }).session(session);
      let realizedProfitLoss = 0;
      if (transactionType === "BUY") {
        const previousQuantity = holding?.quantity || 0;
        const totalQuantity = previousQuantity + quantity;
        const averagePrice = round2(((previousQuantity * (holding?.averagePrice || 0)) + quantity * price) / totalQuantity);
        updatedHolding = await Holding.findOneAndUpdate(
          { userId, instrumentKey },
          { $set: { symbol, instrumentKey, quantity: totalQuantity, averagePrice }, $setOnInsert: { userId } },
          { upsert: true, new: true, runValidators: true, session }
        );
      } else {
        if (!holding || holding.quantity < quantity) {
          const error = new Error("You do not have enough shares to sell that quantity.");
          error.status = 409;
          throw error;
        }
        realizedProfitLoss = round2((price - holding.averagePrice) * quantity);
        if (holding.quantity === quantity) {
          await Holding.deleteOne({ _id: holding._id, userId }, { session });
          updatedHolding = null;
        } else {
          holding.quantity -= quantity;
          await holding.save({ session });
          updatedHolding = holding;
        }
      }
      [savedTransaction] = await Transaction.create([{
        userId, symbol, instrumentKey, transactionType, quantity, price,
        totalAmount: round2(quantity * price), realizedProfitLoss,
      }], { session });
    });
  } finally {
    await session.endSession();
  }
  res.status(201).json({ ok: true, transaction: savedTransaction, holding: updatedHolding });
});
