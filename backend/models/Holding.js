import mongoose from "mongoose";

const holdingSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  symbol: { type: String, required: true, uppercase: true, trim: true },
  instrumentKey: { type: String, required: true, trim: true },
  quantity: { type: Number, required: true, min: 0 },
  averagePrice: { type: Number, required: true, min: 0 },
}, { timestamps: true });

holdingSchema.index({ userId: 1, instrumentKey: 1 }, { unique: true });

export default mongoose.model("Holding", holdingSchema);
