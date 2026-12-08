import mongoose from "mongoose";
import { protectContactData } from "../utils/contactDataEncryption.js";

const digitalProfileSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true, unique: true, index: true },
    productSlug: { type: String, required: true, enum: ["creator-profile", "professional-profile", "business-profile"], index: true },
    profileKind: { type: String, enum: ["creator", "professional", "business", "employee"], required: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "CompanyProfile", default: null, index: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, match: /^[a-z0-9](?:[a-z0-9.-]{1,38}[a-z0-9])?$/ },
    previousSlugs: { type: [String], default: [] },
    theme: { type: String, default: "clean", trim: true },
    language: { type: String, default: "en", trim: true, maxlength: 12 },
    data: { type: mongoose.Schema.Types.Mixed, default: {} },
    settings: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: { type: String, enum: ["draft", "active", "paused"], default: "draft", index: true },
    publicEnabled: { type: Boolean, default: true }
}, { timestamps: true });

digitalProfileSchema.index({ companyId: 1, profileKind: 1, createdAt: -1 });
protectContactData(digitalProfileSchema);

const DigitalProfile = mongoose.model("DigitalProfile", digitalProfileSchema);
export default DigitalProfile;
