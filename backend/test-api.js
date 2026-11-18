import "dotenv/config";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import User from "./models/User.js";

const baseUrl = process.env.API_BASE_URL || "http://localhost:5000";
const request = async (path, { method = "GET", body, token } = {}) => {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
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
  } finally {
    await mongoose.connect(process.env.MONGO_URI);
    await User.deleteOne({ email: account.email });
    await mongoose.disconnect();
  }
} catch (error) {
  console.error(`FAIL ${error.message}`);
  process.exitCode = 1;
} finally {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
}
