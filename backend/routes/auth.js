import { Router } from "express";
import bcrypt from "bcryptjs";
import User from "../models/User.js";
import jwt from "jsonwebtoken";

const router = Router();

// Must start with a capital letter, have a number and a special character, min 8 chars
const passwordRule = /^[A-Z](?=.*\d)(?=.*[^A-Za-z0-9]).{7,}$/;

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
      user: {
        id: user._id,
        fullName: user.fullName,
        username: user.username,
        email: user.email,
        phone: user.phone,
        dob: user.dob,
        gender: user.gender,
        city: user.city,
        experience: user.experience,
        horizon: user.horizon,
        createdAt: user.createdAt,
      },
    });
    
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});
export default router;