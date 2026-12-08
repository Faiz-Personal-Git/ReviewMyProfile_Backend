import mongoose from "mongoose";
import { configuration } from "../config/configuration.js";
import { syncPhysicalCatalog } from "../services/physicalCatalog.service.js";

if (!configuration.mongoUri) throw new Error("MONGODB_URI is required to seed physical catalog items.");
await mongoose.connect(configuration.mongoUri);
try {
    await syncPhysicalCatalog();
    console.log("Physical card catalog is ready.");
} finally {
    await mongoose.disconnect();
}
