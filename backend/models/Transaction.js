import mongoose from "mongoose";

const transactionSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  symbol: { type: String, required: true, uppercase: true, trim: true },
  instrumentKey: { type: String, required: true, trim: true },
  transactionType: { type: String, required: true, enum: ["BUY", "SELL"] },
  quantity: { type: Number, required: true, min: 1 },
  price: { type: Number, required: true, min: 0 },
  totalAmount: { type: Number, required: true, min: 0 },
  realizedProfitLoss: { type: Number, default: 0 },
  timestamp: { type: Date, default: Date.now, index: true },
}, { timestamps: true });

transactionSchema.index({ userId: 1, timestamp: -1 });

export default mongoose.model("Transaction", transactionSchema);
