import { Router } from "express";
import Notification from "../models/Notification.js";
import auth from "../middleware/auth.js";

const router = Router();
router.use(auth);

// Latest 50 notifications of the logged-in user
router.get("/", async (req, res) => {
  try {
    const items = await Notification.find({ user: req.userId }).sort({ createdAt: -1 }).limit(50);
    res.json(items);
  } catch {
    res.status(500).json({ message: "Server error" });
  }
});

// Mark all as read (must come before "/:id/read")
router.patch("/read-all", async (req, res) => {
  try {
    await Notification.updateMany({ user: req.userId, read: false }, { read: true });
    res.json({ message: "All marked as read" });
  } catch {
    res.status(500).json({ message: "Server error" });
  }
});

// Mark one as read
router.patch("/:id/read", async (req, res) => {
  try {
    const item = await Notification.findOneAndUpdate(
      { _id: req.params.id, user: req.userId },
      { read: true },
      { new: true }
    );
    if (!item) return res.status(404).json({ message: "Notification not found" });
    res.json(item);
  } catch {
    res.status(400).json({ message: "Could not update notification" });
  }
});

export default router;