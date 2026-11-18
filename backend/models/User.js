import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    phone: { type: String, required: true, match: /^\d{10}$/ },
    dob: { type: Date, required: true },
        gender: {
      type: String,
      enum: ["Female", "Male", "Non-binary", "Prefer not to say", ""],
      default: "",
    },
    username: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: /^[a-zA-Z][a-zA-Z0-9_]{3,19}$/,
    },
    city: { type: String, required: true, trim: true },
        experience: { type: String, default: "Beginner" },
    horizon: { type: String, default: "Medium term" },
    password: { type: String, required: true },
  },
  { timestamps: true }
);

export default mongoose.model("User", userSchema);
