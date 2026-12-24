import mongoose from "mongoose";

const digitalProfileScanSchema = new mongoose.Schema({
    profileId: { type: mongoose.Schema.Types.ObjectId, ref: "DigitalProfile", required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    source: { type: String, enum: ["qr", "nfc", "link"], default: "link" },
    sessionId: { type: String, trim: true, default: "" },
    deviceType: { type: String, enum: ["mobile", "tablet", "desktop", "unknown"], default: "unknown" },
    country: { type: String, trim: true, default: "Unknown", maxlength: 80 },
    city: { type: String, trim: true, default: "Unknown", maxlength: 100 },
    utmSource: { type: String, trim: true, default: "", maxlength: 80 },
    utmMedium: { type: String, trim: true, default: "", maxlength: 80 },
    utmCampaign: { type: String, trim: true, default: "", maxlength: 120 },
    referrer: { type: String, trim: true, default: "", maxlength: 180 },
    tagLabel: { type: String, trim: true, default: "", maxlength: 80 },
    viewedAt: { type: Date, default: Date.now, index: true }
}, { timestamps: true });

digitalProfileScanSchema.index({ profileId: 1, viewedAt: -1 });

const DigitalProfileScan = mongoose.model("DigitalProfileScan", digitalProfileScanSchema);
export default DigitalProfileScan;
