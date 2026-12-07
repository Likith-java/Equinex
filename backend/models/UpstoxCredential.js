import mongoose from "mongoose";

const upstoxCredentialSchema = new mongoose.Schema({
  _id: { type: String, default: "upstox-market-data" },
  encryptedAccessToken: { type: String, default: null, select: false },
  iv: { type: String, default: null, select: false },
  authTag: { type: String, default: null, select: false },
  expiresAt: { type: Date, default: null },
  status: { type: String, enum: ["active", "expired", "rejected", "storage-error"], default: "active" },
  authMethod: { type: String, enum: ["oauth-persistent", "environment", "none"], default: "none" },
}, { timestamps: true, versionKey: false });

export default mongoose.models.UpstoxCredential || mongoose.model("UpstoxCredential", upstoxCredentialSchema);
