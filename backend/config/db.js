import mongoose from "mongoose";

const connectDB = async () => {
  const uri = process.env.MONGO_URI;
  if (!uri || /YOUR_NEW_MONGODB_CONNECTION_STRING|<db_username>|<db_password>|<cluster-host>|<database>/i.test(uri)) {
    console.error("[Database] Set a valid MongoDB Atlas URI in backend/.env.");
    return false;
  }

  // Atlas can be briefly unreachable during startup (DNS, network or a cold
  // cluster). Retry a few times instead of leaving the API running with a
  // permanently disconnected database.
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const conn = await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
      console.log(`[Database] MongoDB connected: ${conn.connection.name}`);
      return true;
    } catch (error) {
      console.error(`[Database] MongoDB connection failed (attempt ${attempt}/3): ${error.message}`);
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
  return false;
};

export default connectDB;
