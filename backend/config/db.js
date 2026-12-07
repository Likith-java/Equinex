import mongoose from "mongoose";

const connectDB = async () => {
  const uri = process.env.MONGO_URI;
  if (!uri || /YOUR_NEW_MONGODB_CONNECTION_STRING|<db_username>|<db_password>|<cluster-host>|<database>/i.test(uri)) {
    console.error("[Database] Set a valid MongoDB Atlas URI in backend/.env.");
    return false;
  }

  try {
    const conn = await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
    console.log(`[Database] MongoDB connected: ${conn.connection.name}`);
    return true;
  } catch (error) {
    console.error(`[Database] MongoDB connection failed: ${error.message}`);
    return false;
  }
};

export default connectDB;
