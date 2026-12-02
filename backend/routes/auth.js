import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import auth from "../middleware/auth.js";

const router = Router();

// Must start with a capital letter, have a number and a special character, min 8 chars
const passwordRule = /^[A-Z](?=.*\d)(?=.*[^A-Za-z0-9]).{7,}$/;

const EXPERIENCE = ["Beginner", "Intermediate", "Advanced"];
const HORIZON = ["Short term", "Medium term", "Long term"];

// The user fields the frontend is allowed to see
const publicUser = (user) => ({
  id: user._id,
  fullName: user.fullName,
  username: user.username,
  email: user.email,
  phone: user.phone,
  dob: user.dob ? user.dob.toISOString().slice(0, 10) : "",
  gender: user.gender,
  city: user.city,
  experience: user.experience,
  horizon: user.horizon,
  createdAt: user.createdAt,
});

// ---------------------------------------------------------------------------
// Signup
// ---------------------------------------------------------------------------
router.post("/signup", async (req, res) => {
  try {
    const {
      fullName,
      email,
      phone,
      dob,
      gender,
      username,
      city,
      experience,
      horizon,
      password,
      confirmPassword,
    } = req.body;

    if (!fullName || !email || !phone || !dob || !username || !city || !password) {
      return res.status(400).json({ message: "Please fill all required fields" });
    }

    if (password !== confirmPassword) {
      return res.status(400).json({ message: "Passwords do not match" });
    }

    if (!passwordRule.test(password)) {
      return res.status(400).json({
        message:
          "Password must be at least 8 characters, start with a capital letter, and include a number and a special character",
      });
    }

    const existing = await User.findOne({
      $or: [{ email: email.toLowerCase() }, { username: username.toLowerCase() }],
    });
    if (existing) {
      return res.status(409).json({ message: "Email or username already in use" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await User.create({
      fullName,
      email,
      phone,
      dob,
      gender,
      username,
      city,
      experience: EXPERIENCE.includes(experience) ? experience : undefined,
      horizon: HORIZON.includes(horizon) ? horizon : undefined,
      password: hashedPassword,
    });

    res.status(201).json({ message: "Account created successfully", userId: user._id });
  } catch (err) {
    if (err.name === "ValidationError") {
      return res.status(400).json({ message: err.message });
    }
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

// ---------------------------------------------------------------------------
// Login (email or username + password)
// ---------------------------------------------------------------------------
router.post("/login", async (req, res) => {
  try {
    const { identifier, password, rememberMe } = req.body;

    if (!identifier || !password) {
      return res.status(400).json({ message: "Enter your email/username and password" });
    }

    const id = identifier.toLowerCase().trim();
    const user = await User.findOne({ $or: [{ email: id }, { username: id }] });

    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, {
      expiresIn: rememberMe ? "30d" : "1d",
    });

    res.json({
      token,
      user: publicUser(user),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

// ---------------------------------------------------------------------------
// Change password (logged-in users)
// ---------------------------------------------------------------------------
router.put("/change-password", auth, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: "Enter your current and new password." });
    }
    if (!passwordRule.test(newPassword)) {
      return res.status(400).json({
        message:
          "Password must be at least 8 characters, start with a capital letter, and include a number and a special character.",
      });
    }
    if (currentPassword === newPassword) {
      return res.status(400).json({ message: "New password must be different from the current one." });
    }

    const user = await User.findById(req.userId);
    if (!user || !(await bcrypt.compare(currentPassword, user.password))) {
      return res.status(401).json({ message: "Your current password is incorrect." });
    }

    const hashed = await bcrypt.hash(newPassword, 10);
    await User.updateOne({ _id: user._id }, { password: hashed });

    res.json({ message: "Password updated" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

// ---------------------------------------------------------------------------
// Update profile (logged-in users). Email, phone and username are never changed.
// ---------------------------------------------------------------------------
router.put("/profile", auth, async (req, res) => {
  try {
    const { fullName, dob, gender, city, experience, horizon } = req.body;

    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ message: "User not found" });

    if (fullName !== undefined) {
      if (String(fullName).trim().length < 2) {
        return res.status(400).json({ message: "Please enter your full name." });
      }
      user.fullName = String(fullName).trim();
    }
    if (city !== undefined) {
      if (!String(city).trim()) {
        return res.status(400).json({ message: "Please enter your city." });
      }
      user.city = String(city).trim();
    }
    if (dob) {
      const date = new Date(dob);
      if (Number.isNaN(date.getTime())) {
        return res.status(400).json({ message: "Invalid date of birth." });
      }
      user.dob = date;
    }
    if (gender !== undefined) user.gender = gender;
    if (experience !== undefined) {
      if (!EXPERIENCE.includes(experience)) {
        return res.status(400).json({ message: "Invalid experience level." });
      }
      user.experience = experience;
    }
    if (horizon !== undefined) {
      if (!HORIZON.includes(horizon)) {
        return res.status(400).json({ message: "Invalid investment horizon." });
      }
      user.horizon = horizon;
    }

    await user.save();
    res.json({ user: publicUser(user) });
  } catch (err) {
    if (err.name === "ValidationError") {
      return res.status(400).json({ message: err.message });
    }
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

export default router;