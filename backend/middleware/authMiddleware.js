import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "../models/User.js";

export const protect = async (req, res, next) => {
  const authorization = req.headers.authorization || "";
  if (!authorization.startsWith("Bearer ")) {
    return res.status(401).json({ ok: false, message: "Sign in to access this resource." });
  }
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    return res.status(503).json({ ok: false, message: "Authentication is not configured on the server." });
  }

  let decoded;
  try {
    const token = authorization.slice(7).trim();
    decoded = jwt.verify(token, process.env.JWT_SECRET, {
      issuer: "equinex-api",
      audience: "equinex-client",
    });
  } catch (error) {
    const message = error.name === "TokenExpiredError"
      ? "Session expired. Please log in again."
      : "Invalid authentication token. Please log in again.";
    return res.status(401).json({ ok: false, message });
  }

  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({ ok: false, message: "The database is unavailable. Please try again shortly." });
  }
  try {
    const user = await User.findById(decoded.id).select("-password");
    if (!user) return res.status(401).json({ ok: false, message: "Account not found. Please sign in again." });
    req.user = user;
    return next();
  } catch (error) {
    console.error("Authentication lookup error:", error.message);
    return res.status(500).json({ ok: false, message: "Could not verify the current session." });
  }
};
