import dotenv from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { app } from "./app.js";
import connectDB from "./db/index.js";

const backendDir = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(backendDir, "../.env") });

const port = Number(process.env.PORT) || 8000;

try {
  await connectDB();
  app.listen(port, () => {
    console.log(`CampusConnect API listening on http://localhost:${port}`);
  });
} catch (error) {
  console.error("MongoDB connection failed:", error.message);
  process.exit(1);
}
