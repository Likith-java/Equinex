import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import dotenv from "dotenv";
import authRoutes from "./routes/auth.js";
import noteRoutes from "./routes/notes.js";
import newsRoutes from "./routes/news.js";
import notificationRoutes from "./routes/notifications.js";
import { startReminders } from "./jobs/reminders.js";
import eventRoutes from "./routes/events.js";
import dns from "dns";
dns.setServers(["8.8.8.8", "1.1.1.1"]);

dotenv.config();

const app = express();
app.use(cors({ origin: "http://localhost:5173", methods: ["GET", "POST", "PUT", "DELETE"] }));
app.use(express.json());

app.use("/api/auth", authRoutes);
app.use("/api/notes", noteRoutes);
app.use("/api/news", newsRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/events", eventRoutes);

app.get("/", (req, res) => {
  res.send("Equinex backend is running");
});

mongoose
  .connect(process.env.MONGO_URI)
    .then(() => {
    console.log("MongoDB connected");
    app.listen(process.env.PORT, () =>
      console.log(`Server running on port ${process.env.PORT}`)
    );
    startReminders();
  })
  .catch((err) => console.error("MongoDB connection error:", err.message));