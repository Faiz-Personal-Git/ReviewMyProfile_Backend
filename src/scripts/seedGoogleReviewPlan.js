import mongoose from "mongoose";
import { configuration } from "../config/configuration.js";
import { syncPackageCatalog } from "../services/packageCatalog.service.js";

if (!configuration.mongoUri) throw new Error("MONGODB_URI is required to seed the Blinq package catalog.");
await mongoose.connect(configuration.mongoUri);
try {
    await syncPackageCatalog();
    console.log("Blinq packages and recurring plans are ready.");
} finally {
    await mongoose.disconnect();
}
