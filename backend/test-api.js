import "dotenv/config";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import User from "./models/User.js";
import Holding from "./models/Holding.js";
import Transaction from "./models/Transaction.js";

const baseUrl = process.env.API_BASE_URL || "http://localhost:5000";
const request = async (path, { method = "GET", body, token, headers: extraHeaders = {} } = {}) => {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extraHeaders,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, data: await response.json() };
};

const passed = (name) => console.log(`PASS ${name}`);

try {
  const health = await request("/api/health");
  assert.equal(health.status, 200, "MongoDB Atlas must be connected before running integration tests");
  assert.equal(health.data.database, "connected");
  passed("health reports connected MongoDB");

  const missingFields = await request("/api/auth/register", { method: "POST", body: {} });
  assert.equal(missingFields.status, 400);
  passed("registration validates required fields");

  const unauthenticated = await request("/api/auth/profile");
  assert.equal(unauthenticated.status, 401);
  passed("profile rejects a missing token");

  const invalidToken = await request("/api/auth/profile", { token: "not-a-valid-jwt" });
  assert.equal(invalidToken.status, 401);
  passed("profile rejects an invalid token");

  const unique = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const account = {
    fullName: "Equinex API Test",
    email: `api-test-${unique}@example.com`,
    username: `test${unique}`.slice(0, 20),
    password: "Password123!",
    phone: "9876543210",
  };
  const secondAccount = {
    fullName: "Equinex Portfolio Isolation Test",
    email: `portfolio-isolation-${unique}@example.com`,
    username: `iso${unique}`.slice(0, 20),
    password: "Password123!",
    phone: "9876543211",
  };

  try {
    const registration = await request("/api/auth/register", { method: "POST", body: account });
    assert.equal(registration.status, 201);
    assert.ok(registration.data.token);
    assert.equal("password" in registration.data.user, false);
    passed("registration hashes password and returns a safe user profile");

    const duplicateEmail = await request("/api/auth/register", {
      method: "POST", body: { ...account, username: `other${unique}`.slice(0, 20) },
    });
    assert.equal(duplicateEmail.status, 409);
    passed("duplicate email is rejected");

    const duplicateUsername = await request("/api/auth/register", {
      method: "POST", body: { ...account, email: `other-${unique}@example.com` },
    });
    assert.equal(duplicateUsername.status, 409);
    passed("duplicate username is rejected");

    const wrongPassword = await request("/api/auth/login", {
      method: "POST", body: { identifier: account.email, password: "WrongPassword1!" },
    });
    assert.equal(wrongPassword.status, 401);
    passed("incorrect password is rejected");

    const login = await request("/api/auth/login", {
      method: "POST", body: { identifier: account.username, password: account.password },
    });
    assert.equal(login.status, 200);
    assert.ok(login.data.token);
    passed("login accepts username and issues a JWT");

    const profile = await request("/api/auth/profile", { token: login.data.token });
    assert.equal(profile.status, 200);
    assert.equal(profile.data.user.email, account.email);
    assert.equal("password" in profile.data.user, false);
    passed("valid JWT unlocks profile without exposing password");

    const secondRegistration = await request("/api/auth/register", { method: "POST", body: secondAccount });
    assert.equal(secondRegistration.status, 201);
    const instrumentSearch = await request("/api/market/search?q=RELIANCE");
    assert.equal(instrumentSearch.status, 200);
    const reliance = (instrumentSearch.data.data || []).find((item) => item.symbol === "RELIANCE");
    assert.ok(reliance?.instrumentKey, "Market search must return a RELIANCE identifier");
    passed("portfolio tests use a normalized RELIANCE identifier");

    const buyKey = `buy-key-${unique}`;
    const buy = await request("/api/portfolio/buy", {
      method: "POST", token: login.data.token, headers: { "Idempotency-Key": buyKey },
      body: { symbol: reliance.symbol, instrumentKey: reliance.instrumentKey, quantity: 10, price: 100 },
    });
    assert.equal(buy.status, 201);
    const duplicateBuy = await request("/api/portfolio/buy", {
      method: "POST", token: login.data.token, headers: { "Idempotency-Key": buyKey },
      body: { symbol: reliance.symbol, instrumentKey: reliance.instrumentKey, quantity: 10, price: 100 },
    });
    assert.equal(duplicateBuy.status, 200);
    assert.equal(duplicateBuy.data.duplicate, true);
    passed("buy transaction is recorded once when a request is retried");

    const additionalBuy = await request("/api/portfolio/buy", {
      method: "POST", token: login.data.token,
      body: { symbol: reliance.symbol, instrumentKey: reliance.instrumentKey, quantity: 5, price: 130 },
    });
    assert.equal(additionalBuy.status, 201);
    const afterBuys = await request("/api/portfolio/holdings", { token: login.data.token });
    assert.equal(afterBuys.data.holdings[0].quantity, 15);
    assert.equal(afterBuys.data.holdings[0].averagePrice, 110);
    passed("additional buys update quantity and weighted-average cost");

    const insufficientSale = await request("/api/portfolio/sell", {
      method: "POST", token: login.data.token,
      body: { symbol: reliance.symbol, instrumentKey: reliance.instrumentKey, quantity: 16, price: 150 },
    });
    assert.equal(insufficientSale.status, 409);
    passed("selling more shares than held is rejected");

    const partialSale = await request("/api/portfolio/sell", {
      method: "POST", token: login.data.token,
      body: { symbol: reliance.symbol, instrumentKey: reliance.instrumentKey, quantity: 5, price: 150 },
    });
    assert.equal(partialSale.status, 201);
    assert.equal(partialSale.data.transaction.realizedProfitLoss, 200);
    const remaining = await request("/api/portfolio/holdings", { token: login.data.token });
    assert.equal(remaining.data.holdings[0].quantity, 10);
    passed("partial sale reduces shares and records realized profit");

    const finalSale = await request("/api/portfolio/sell", {
      method: "POST", token: login.data.token,
      body: { symbol: reliance.symbol, instrumentKey: reliance.instrumentKey, quantity: 10, price: 90 },
    });
    assert.equal(finalSale.status, 201);
    assert.equal(finalSale.data.holding, null);
    const history = await request("/api/portfolio/transactions", { token: login.data.token });
    assert.equal(history.data.transactions.length, 4);
    passed("selling the remaining shares deletes the holding and preserves transaction history");

    const otherPortfolio = await request("/api/portfolio/holdings", { token: secondRegistration.data.token });
    const otherTransactions = await request("/api/portfolio/transactions", { token: secondRegistration.data.token });
    assert.equal(otherPortfolio.data.holdings.length, 0);
    assert.equal(otherTransactions.data.transactions.length, 0);
    passed("another authenticated user cannot read this user's portfolio");
  } finally {
    await mongoose.connect(process.env.MONGO_URI);
    const testUsers = await User.find({ email: { $in: [account.email, secondAccount.email] } }).select("_id").lean();
    const userIds = testUsers.map((user) => user._id);
    await Promise.all([
      User.deleteMany({ _id: { $in: userIds } }),
      Holding.deleteMany({ userId: { $in: userIds } }),
      Transaction.deleteMany({ userId: { $in: userIds } }),
    ]);
    await mongoose.disconnect();
  }
} catch (error) {
  console.error(`FAIL ${error.message}`);
  process.exitCode = 1;
} finally {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
}
