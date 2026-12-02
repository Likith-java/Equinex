import crypto from "node:crypto";
import mongoose from "mongoose";
import UpstoxCredential from "../models/UpstoxCredential.js";

const CREDENTIAL_ID = "upstox-market-data";

function getEncryptionKey() {
  const value = process.env.UPSTOX_TOKEN_ENCRYPTION_KEY?.trim() || "";
  if (!/^[a-f\d]{64}$/i.test(value)) {
    const error = new Error("UPSTOX_TOKEN_ENCRYPTION_KEY must be a 64-character hex-encoded 256-bit key.");
    error.code = "UPSTOX_TOKEN_KEY_NOT_CONFIGURED";
    throw error;
  }
  return Buffer.from(value, "hex");
}

export function isTokenEncryptionKeyConfigured() {
  try { getEncryptionKey(); return true; } catch { return false; }
}

export function encryptUpstoxToken(accessToken) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(accessToken, "utf8"), cipher.final()]);
  return {
    encryptedAccessToken: encrypted.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
  };
}

export function decryptUpstoxToken(record) {
  const decipher = crypto.createDecipheriv("aes-256-gcm", getEncryptionKey(), Buffer.from(record.iv, "base64"));
  decipher.setAuthTag(Buffer.from(record.authTag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(record.encryptedAccessToken, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

function assertDatabaseReady() {
  if (mongoose.connection.readyState !== 1) {
    const error = new Error("MongoDB is unavailable for secure Upstox token storage.");
    error.code = "UPSTOX_TOKEN_STORE_UNAVAILABLE";
    throw error;
  }
}

export async function readUpstoxCredential() {
  assertDatabaseReady();
  return UpstoxCredential.findById(CREDENTIAL_ID)
    .select("+encryptedAccessToken +iv +authTag expiresAt status authMethod")
    .lean();
}

export async function saveUpstoxCredential(accessToken, expiresAt) {
  assertDatabaseReady();
  const encrypted = encryptUpstoxToken(accessToken);
  await UpstoxCredential.findByIdAndUpdate(CREDENTIAL_ID, {
    $set: { ...encrypted, expiresAt, status: "active", authMethod: "oauth-persistent" },
  }, { upsert: true, new: true, runValidators: true });
}

export async function recordUpstoxCredentialState(status, authMethod, expiresAt = null) {
  assertDatabaseReady();
  await UpstoxCredential.findByIdAndUpdate(CREDENTIAL_ID, {
    $set: {
      encryptedAccessToken: null,
      iv: null,
      authTag: null,
      expiresAt,
      status,
      authMethod,
    },
  }, { upsert: true, new: true, runValidators: true });
}
