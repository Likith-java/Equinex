import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    note: { type: mongoose.Schema.Types.ObjectId, ref: "Note" },
    title: { type: String, required: true },
    message: { type: String, default: "" },
    destination: { type: String, default: "/market-calendar/full" },
    read: { type: Boolean, default: false },
    emailSent: { type: Boolean, default: false }, // used in the email step
    // Stops the same reminder being created twice
    key: { type: String, unique: true, sparse: true },
  },
  { timestamps: true }
);

notificationSchema.set("toJSON", {
  transform: (_doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    delete ret.__v;
    return ret;
  },
});

export default mongoose.model("Notification", notificationSchema);