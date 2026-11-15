import mongoose from "mongoose";

const safetyTagScanSchema = new mongoose.Schema({
    tagId: { type: mongoose.Schema.Types.ObjectId, ref: "SafetyTag", required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    productSlug: { type: String, required: true, enum: ["family-safety-tag", "pet-safety-tag", "vehicle-safety-tag", "luggage-safety-tag"] },
    scanType: { type: String, required: true, enum: ["qr", "nfc"] },
    sessionId: { type: String, trim: true, default: "" },
    deviceType: { type: String, enum: ["mobile", "tablet", "desktop", "unknown"], default: "unknown" },
    browser: { type: String, trim: true, default: "Unknown" },
    scannedAt: { type: Date, default: Date.now, index: true }
}, { timestamps: true });

safetyTagScanSchema.index({ tagId: 1, scannedAt: -1 });

const SafetyTagScan = mongoose.model("SafetyTagScan", safetyTagScanSchema);
export default SafetyTagScan;
