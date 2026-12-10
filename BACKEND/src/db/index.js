import mongoose from "mongoose";
import dns from"node:dns";
dns.setServers(["1.1.1.1", "8.8.8.8"]);
import { DB_NAME } from "../constants.js";
const connectDB = async ()=>{
    const mongoUri = process.env.MONGO_URI || process.env.MONGODB_URI;
    if (!mongoUri) {
        throw new Error("Set MONGO_URI in BACKEND/.env");
    }

    const connectionInstance = await mongoose.connect(mongoUri, { dbName: DB_NAME });
    console.log(`MongoDB connected: ${connectionInstance.connection.host}`);
}

export default connectDB;
