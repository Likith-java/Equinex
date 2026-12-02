import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import Holding from "../models/Holding.js";
import Transaction from "../models/Transaction.js";
import { verifyPortfolioInstrument } from "./marketController.js";
import { getInstrumentQuotes, getHistoricalCandles } from "../services/marketData/marketDataProvider.js";

const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const round2 = (value) => Math.round(value * 100) / 100;
const portfolioLocks = new Map();

async function withPortfolioLock(key, action) {
  const previous = portfolioLocks.get(key) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => { release = resolve; });
  portfolioLocks.set(key, current);
  await previous;
  try { return await action(); }
  finally {
    release();
    if (portfolioLocks.get(key) === current) portfolioLocks.delete(key);
  }
}

const transactionsUnsupported = (error) => /Transaction numbers are only allowed on a replica set member or mongos|does not support transactions/i.test(error?.message || "");
const getQuotesForHoldings = async (holdings) => {
  const bySymbol = new Map();
  for (const holding of holdings) {
    const key = holding.instrumentKey || `NSE_EQ|${holding.symbol}`;
    if (!bySymbol.has(key)) bySymbol.set(key, []);
    bySymbol.get(key).push(holding.instrumentKey);
  }
  const keys = [...bySymbol.keys()];
  const quoteBatches = [];
  for (let index = 0; index < keys.length; index += 100) quoteBatches.push(await getInstrumentQuotes(keys.slice(index, index + 100)));
  return quoteBatches.flat().flatMap((quote) => (bySymbol.get(quote.instrumentKey) || []).map((instrumentKey) => ({ ...quote, instrumentKey })));
};

export const getHoldings = asyncRoute(async (req, res) => {
  const holdings = await Holding.find({ userId: req.user._id }).sort({ symbol: 1 }).lean();
  res.json({ holdings });
});

export const getTransactions = asyncRoute(async (req, res) => {
  const transactions = await Transaction.find({ userId: req.user._id }).sort({ timestamp: -1 }).limit(100).lean();
  res.json({ transactions });
});

export const getPortfolioSummary = asyncRoute(async (req, res) => {
  const [holdings, transactions] = await Promise.all([
    Holding.find({ userId: req.user._id }).lean(),
    Transaction.find({ userId: req.user._id }).select("transactionType totalAmount realizedProfitLoss").lean(),
  ]);

  const realizedProfitLoss = round2(transactions.reduce((sum, transaction) => sum + (transaction.realizedProfitLoss || 0), 0));
  const totalInvestedCapital = round2(transactions.filter((transaction) => transaction.transactionType === "BUY").reduce((sum, transaction) => sum + (transaction.totalAmount || 0), 0));

  if (!holdings.length) {
    return res.json({
      summary: {
        totalInvested: 0,
        investedCapital: totalInvestedCapital,
        currentValue: 0,
        realizedProfitLoss,
        unrealizedProfitLoss: 0,
        totalProfitLoss: realizedProfitLoss,
        returnPercent: 0,
        todayProfitLoss: 0,
        pricesAvailable: true,
        previousClosesAvailable: true,
        updatedAt: new Date().toISOString(),
      },
    });
  }

  const quotes = await getQuotesForHoldings(holdings);
  const quoteByKey = new Map(quotes.map((quote) => [quote.instrumentKey, quote]));
  const totalInvested = round2(holdings.reduce((sum, holding) => sum + holding.quantity * (holding.averagePrice || 0), 0));

  const allCurrentPrices = holdings.every((holding) => Number.isFinite(quoteByKey.get(holding.instrumentKey)?.price));
  const allPreviousCloses = holdings.every((holding) => Number.isFinite(quoteByKey.get(holding.instrumentKey)?.prevClose));

  // If live quotes exist, calculate current value. If a quote is temporarily missing, fall back to holding averagePrice
  const currentValue = round2(holdings.reduce((sum, holding) => {
    const q = quoteByKey.get(holding.instrumentKey);
    const price = Number.isFinite(q?.price) ? q.price : (holding.averagePrice || 0);
    return sum + holding.quantity * price;
  }, 0));

  const unrealizedProfitLoss = round2(currentValue - totalInvested);
  const totalProfitLoss = round2(realizedProfitLoss + unrealizedProfitLoss);

  const todayProfitLoss = round2(holdings.reduce((sum, holding) => {
    const quote = quoteByKey.get(holding.instrumentKey);
    if (quote && Number.isFinite(quote.price) && Number.isFinite(quote.prevClose)) {
      return sum + holding.quantity * (quote.price - quote.prevClose);
    }
    return sum;
  }, 0));

  const baseCapital = totalInvestedCapital > 0 ? totalInvestedCapital : totalInvested;
  const returnPercent = baseCapital > 0 ? round2((totalProfitLoss / baseCapital) * 100) : 0;

  res.json({
    summary: {
      totalInvested,
      investedCapital: totalInvestedCapital,
      currentValue,
      realizedProfitLoss,
      unrealizedProfitLoss,
      totalProfitLoss,
      returnPercent,
      todayProfitLoss,
      pricesAvailable: allCurrentPrices,
      previousClosesAvailable: allPreviousCloses,
      updatedAt: new Date().toISOString(),
    },
  });
});

export const getPortfolioAllocation = asyncRoute(async (req, res) => {
  const holdings = await Holding.find({ userId: req.user._id }).lean();
  if (!holdings.length) return res.json({ allocation: [], currentValue: 0, pricesAvailable: true });
  const quotes = await getQuotesForHoldings(holdings);
  const quoteByKey = new Map(quotes.map((quote) => [quote.instrumentKey, quote]));

  const allocation = holdings.reduce((groups, holding) => {
    const quote = quoteByKey.get(holding.instrumentKey);
    const price = Number.isFinite(quote?.price) ? quote.price : (holding.averagePrice || 0);
    const sector = quote?.sector || "Other";
    const value = round2(holding.quantity * price);
    const group = groups.get(sector) || { sector, value: 0 };
    group.value = round2(group.value + value);
    groups.set(sector, group);
    return groups;
  }, new Map());
  const total = round2([...allocation.values()].reduce((sum, group) => sum + group.value, 0));
  res.json({
    allocation: [...allocation.values()].map((group) => ({
      ...group,
      sharePercent: total > 0 ? round2((group.value / total) * 100) : 0,
    })),
    currentValue: total,
    pricesAvailable: holdings.every((holding) => Number.isFinite(quoteByKey.get(holding.instrumentKey)?.price)),
  });
});

export const getPortfolioPerformance = asyncRoute(async (req, res) => {
  const transactions = await Transaction.find({ userId: req.user._id }).sort({ timestamp: 1 }).lean();
  if (!transactions.length) return res.json({ period: "1Y", points: [], complete: true });
  const instrumentKeys = [...new Set(transactions.map((transaction) => transaction.instrumentKey))];
  const histories = [];
  for (let index = 0; index < instrumentKeys.length; index += 4) {
    const batch = await Promise.all(instrumentKeys.slice(index, index + 4).map(async (key) => {
      const related = transactions.find((transaction) => transaction.instrumentKey === key);
      const result = await getHistoricalCandles(related.symbol, "1Y", key);
      return [key, result.points || []];
    }));
    histories.push(...batch);
  }
  const historyByKey = new Map(histories);
  const dates = [...new Set(histories.flatMap(([, history]) => history.map((point) => point.date)))].sort();
  const points = dates.map((date) => {
    let value = 0;
    let complete = true;
    for (const key of instrumentKeys) {
      const relevant = transactions.filter((transaction) => transaction.instrumentKey === key && String(transaction.timestamp).slice(0, 10) <= date);
      const quantity = relevant.reduce((sum, transaction) => sum + (transaction.transactionType === "BUY" ? transaction.quantity : -transaction.quantity), 0);
      if (quantity <= 0) continue;
      const point = historyByKey.get(key)?.find((item) => item.date === date);
      if (!point || !Number.isFinite(point.price)) { complete = false; continue; }
      value += quantity * point.price;
    }
    return { date, value: complete ? round2(value) : null, complete };
  });
  res.json({ period: "1Y", points, complete: points.every((point) => point.complete) });
});

export const createTransaction = asyncRoute(async (req, res) => {
  const symbol = String(req.body?.symbol || "").trim().toUpperCase();
  const transactionType = String(req.body?.transactionType || "").toUpperCase();
  const quantity = Number(req.body?.quantity);
  const price = Number(req.body?.price);
  const requestedIdempotencyKey = String(req.get("Idempotency-Key") || req.body?.idempotencyKey || "").trim();

  if (!symbol || !["BUY", "SELL"].includes(transactionType)) {
    return res.status(400).json({ ok: false, message: "Choose a stock and a BUY or SELL transaction." });
  }
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1_000_000) {
    return res.status(400).json({ ok: false, message: "Quantity must be a whole number between 1 and 1,000,000." });
  }
  if (!Number.isFinite(price) || price <= 0 || price > 100_000_000) {
    return res.status(400).json({ ok: false, message: "Enter a valid price greater than zero." });
  }
  if (requestedIdempotencyKey && !/^[A-Za-z0-9._:-]{8,100}$/.test(requestedIdempotencyKey)) return res.status(400).json({ ok: false, message: "Invalid transaction idempotency key." });
  const idempotencyKey = requestedIdempotencyKey || randomUUID();

  if (idempotencyKey) {
    const existing = await Transaction.findOne({ userId: req.user._id, idempotencyKey }).lean();
    if (existing) return res.json({ ok: true, duplicate: true, transaction: existing });
  }

  const instrument = await verifyPortfolioInstrument(symbol, String(req.body?.instrumentKey || ""));
  const userId = req.user._id;
  const requestedInstrumentKey = String(req.body?.instrumentKey || "").trim();
  const isLegacyKey = requestedInstrumentKey !== instrument.instrument_key && /^(NSE|BSE)_EQ\|[A-Za-z0-9&-]{1,25}$/.test(requestedInstrumentKey) && requestedInstrumentKey.split("|").at(-1).toUpperCase() === symbol;
  const instrumentKey = isLegacyKey ? requestedInstrumentKey : instrument.instrument_key;
  const session = await mongoose.startSession();
  let savedTransaction;
  let updatedHolding;
  let duplicateTransaction = false;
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
        totalAmount: round2(quantity * price), realizedProfitLoss, ...(idempotencyKey ? { idempotencyKey } : {}),
      }], { session });
    });
  } catch (error) {
    if (transactionsUnsupported(error)) {
      const lockKey = `${userId}:${instrumentKey}`;
      await withPortfolioLock(lockKey, async () => {
        const original = await Holding.findOne({ userId, instrumentKey }).lean();
        let realizedProfitLoss = 0;
        if (transactionType === "SELL" && (!original || original.quantity < quantity)) {
          const insufficient = new Error("You do not have enough shares to sell that quantity.");
          insufficient.status = 409;
          throw insufficient;
        }
        if (transactionType === "BUY") {
          const previousQuantity = original?.quantity || 0;
          const totalQuantity = previousQuantity + quantity;
          const averagePrice = round2(((previousQuantity * (original?.averagePrice || 0)) + quantity * price) / totalQuantity);
          updatedHolding = await Holding.findOneAndUpdate(
            { userId, instrumentKey },
            { $set: { symbol, instrumentKey, quantity: totalQuantity, averagePrice }, $setOnInsert: { userId } },
            { upsert: true, new: true, runValidators: true }
          );
        } else {
          realizedProfitLoss = round2((price - original.averagePrice) * quantity);
          if (original.quantity === quantity) {
            await Holding.deleteOne({ _id: original._id, userId });
            updatedHolding = null;
          } else {
            updatedHolding = await Holding.findOneAndUpdate(
              { _id: original._id, userId, quantity: { $gte: quantity } },
              { $inc: { quantity: -quantity } },
              { new: true, runValidators: true }
            );
            if (!updatedHolding) {
              const conflict = new Error("The holding changed during this sale. Refresh the portfolio and retry.");
              conflict.status = 409;
              throw conflict;
            }
          }
        }
        try {
          [savedTransaction] = await Transaction.create([{
            userId, symbol, instrumentKey, transactionType, quantity, price,
            totalAmount: round2(quantity * price), realizedProfitLoss, ...(idempotencyKey ? { idempotencyKey } : {}),
          }]);
        } catch (writeError) {
          if (original) await Holding.replaceOne({ _id: original._id, userId }, original);
          else await Holding.deleteOne({ userId, instrumentKey });
          if (writeError?.code === 11000 && idempotencyKey) {
            const existing = await Transaction.findOne({ userId, idempotencyKey }).lean();
            if (existing) {
              savedTransaction = existing;
              updatedHolding = await Holding.findOne({ userId, instrumentKey }).lean();
              duplicateTransaction = true;
              return;
            }
          }
          throw writeError;
        }
      });
    } else {
      if (error?.code === 11000 && idempotencyKey) {
        const existing = await Transaction.findOne({ userId, idempotencyKey }).lean();
        if (existing) return res.json({ ok: true, duplicate: true, transaction: existing });
      }
      throw error;
    }
  } finally {
    await session.endSession();
  }
  res.status(duplicateTransaction ? 200 : 201).json({ ok: true, ...(duplicateTransaction ? { duplicate: true } : {}), transaction: savedTransaction, holding: updatedHolding });
});
