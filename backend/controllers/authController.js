import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "../models/User.js";

const publicUser = (user) => ({
  id: user._id,
  _id: user._id,
  fullName: user.fullName,
  email: user.email,
  username: user.username,
  phone: user.phone,
  dob: user.dob ? user.dob.toISOString().slice(0, 10) : "",
  gender: user.gender,
  city: user.city,
  experience: user.experience,
  horizon: user.horizon,
  createdAt: user.createdAt,
});

const makeToken = (user) => {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error("JWT_SECRET must be configured with at least 32 characters.");
  }
  return jwt.sign(
    { id: user._id.toString(), email: user.email, username: user.username },
    process.env.JWT_SECRET,
    { expiresIn: "7d", issuer: "equinex-api", audience: "equinex-client" }
  );
};

const isDatabaseReady = () => mongoose.connection.readyState === 1;
const databaseUnavailable = (res) => res.status(503).json({
  ok: false,
  message: "The database is unavailable. Check the backend MongoDB Atlas configuration.",
});

export const registerUser = async (req, res) => {
  const fullName = typeof req.body?.fullName === "string" ? req.body.fullName.trim() : "";
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const username = typeof req.body?.username === "string" ? req.body.username.trim().toLowerCase() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";

  if (!fullName || !email || !username || !password) {
    return res.status(400).json({ ok: false, message: "Full name, email, username, and password are required." });
  }
  if (fullName.length < 2 || fullName.length > 80) {
    return res.status(400).json({ ok: false, message: "Full name must be between 2 and 80 characters." });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return res.status(400).json({ ok: false, message: "Please provide a valid email address." });
  }
  if (!/^[a-z][a-z0-9_]{3,19}$/.test(username)) {
    return res.status(400).json({ ok: false, message: "Username must be 4–20 characters, start with a letter, and contain only letters, numbers, or underscores." });
  }
  if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
    return res.status(400).json({ ok: false, message: "Password must be at least 8 characters and no more than 72 bytes." });
  }
  if (!/^[A-Z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    return res.status(400).json({ ok: false, message: "Password must start with a capital letter and include a number and a special character." });
  }
  if (req.body.phone && !/^\d{10}$/.test(String(req.body.phone))) {
    return res.status(400).json({ ok: false, message: "Phone number must be exactly 10 digits." });
  }
  if (!isDatabaseReady()) return databaseUnavailable(res);

  try {
    const existing = await User.findOne({ $or: [{ email }, { username }] }).lean();
    if (existing) {
      const field = existing.email === email ? "email" : "username";
      return res.status(409).json({
        ok: false,
        message: field === "email" ? "An account with this email already exists. Please log in." : "That username is already taken. Please choose another.",
      });
    }

    const user = await User.create({
      fullName,
      email,
      username,
      password: await bcrypt.hash(password, 12),
      phone: req.body.phone ? String(req.body.phone) : "",
      dob: typeof req.body.dob === "string" ? req.body.dob : "",
      gender: typeof req.body.gender === "string" ? req.body.gender : "",
      city: typeof req.body.city === "string" ? req.body.city.trim().slice(0, 100) : "",
      experience: typeof req.body.experience === "string" ? req.body.experience : "Beginner",
      horizon: typeof req.body.horizon === "string" ? req.body.horizon : "Medium term",
    });

    return res.status(201).json({
      ok: true,
      message: "User registered successfully.",
      token: makeToken(user),
      user: publicUser(user),
    });
  } catch (error) {
    if (error.code === 11000) {
      const field = Object.keys(error.keyPattern || {})[0] || "credential";
      return res.status(409).json({ ok: false, message: `An account with this ${field} already exists.` });
    }
    if (error.name === "ValidationError") {
      return res.status(400).json({ ok: false, message: Object.values(error.errors)[0]?.message || "Invalid registration details." });
    }
    console.error("Register error:", error.message);
    return res.status(500).json({ ok: false, message: "Registration failed. Please try again." });
  }
};

export const loginUser = async (req, res) => {
  const identifier = req.body?.identifier ?? req.body?.email ?? req.body?.username;
  const loginId = typeof identifier === "string" ? identifier.trim().toLowerCase() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";

  if (!loginId || !password) {
    return res.status(400).json({ ok: false, message: "Please enter your email or username and password." });
  }
  if (loginId.length > 254 || password.length > 72) {
    return res.status(401).json({ ok: false, message: "Incorrect email/username or password." });
  }
  if (!isDatabaseReady()) return databaseUnavailable(res);

  try {
    const user = await User.findOne({ $or: [{ email: loginId }, { username: loginId }] }).select("+password");
    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ ok: false, message: "Incorrect email/username or password." });
    }
    return res.status(200).json({ ok: true, message: "Login successful.", token: makeToken(user), user: publicUser(user) });
  } catch (error) {
    console.error("Login error:", error.message);
    return res.status(500).json({ ok: false, message: "Login failed. Please try again." });
  }
};

export const getUserProfile = async (req, res) => {
  if (!isDatabaseReady()) return databaseUnavailable(res);
  try {
    const user = await User.findById(req.user._id).select("-password");
    if (!user) return res.status(404).json({ ok: false, message: "User not found." });
    return res.status(200).json({ ok: true, user: publicUser(user) });
  } catch (error) {
    if (error instanceof mongoose.Error.CastError) {
      return res.status(401).json({ ok: false, message: "Invalid authentication token." });
    }
    console.error("Profile error:", error.message);
    return res.status(500).json({ ok: false, message: "Could not fetch profile." });
  }
};

export const updateUserProfile = async (req, res) => {
  if (!isDatabaseReady()) return databaseUnavailable(res);
  const allowed = ["fullName", "dob", "gender", "city", "experience", "horizon"];
  try {
    const user = await User.findById(req.user._id);
    if (!user) return res.status(404).json({ ok: false, message: "User not found." });
    for (const field of allowed) {
      if (req.body?.[field] === undefined) continue;
      if (field === "fullName" || field === "city") {
        const value = String(req.body[field]).trim();
        if (!value) return res.status(400).json({ ok: false, message: `${field === "fullName" ? "Full name" : "City"} cannot be empty.` });
        user[field] = value;
      } else {
        user[field] = req.body[field];
      }
    }
    await user.save();
    return res.json({ ok: true, user: publicUser(user) });
  } catch (error) {
    if (error.name === "ValidationError") return res.status(400).json({ ok: false, message: error.message });
    console.error("Profile update error:", error.message);
    return res.status(500).json({ ok: false, message: "Could not update profile." });
  }
};

export const changeUserPassword = async (req, res) => {
  const currentPassword = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
  const newPassword = typeof req.body?.newPassword === "string" ? req.body.newPassword : "";
  if (!currentPassword || !newPassword) return res.status(400).json({ ok: false, message: "Enter your current and new password." });
  if (newPassword.length < 8 || Buffer.byteLength(newPassword, "utf8") > 72 || !/^[A-Z]/.test(newPassword) || !/\d/.test(newPassword) || !/[^A-Za-z0-9]/.test(newPassword)) {
    return res.status(400).json({ ok: false, message: "New password must start with a capital letter and include a number and a special character." });
  }
  if (currentPassword === newPassword) return res.status(400).json({ ok: false, message: "New password must be different from the current one." });
  if (!isDatabaseReady()) return databaseUnavailable(res);
  try {
    const user = await User.findById(req.user._id).select("+password");
    if (!user || !(await bcrypt.compare(currentPassword, user.password))) {
      return res.status(401).json({ ok: false, message: "Your current password is incorrect." });
    }
    user.password = await bcrypt.hash(newPassword, 12);
    await user.save();
    return res.json({ ok: true, message: "Password updated." });
  } catch (error) {
    console.error("Password update error:", error.message);
    return res.status(500).json({ ok: false, message: "Could not update password." });
  }
};
