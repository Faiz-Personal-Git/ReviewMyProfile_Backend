import mongoose from "mongoose";
import { protectContactData } from "../utils/contactDataEncryption.js";

const digitalProfileLeadSchema = new mongoose.Schema({
    profileId: { type: mongoose.Schema.Types.ObjectId, ref: "DigitalProfile", required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, default: "", trim: true, maxlength: 512 },
    phoneCountryCode: { type: String, default: "+91", trim: true, maxlength: 128 },
    email: { type: String, default: "", trim: true, lowercase: true, maxlength: 512 },
    message: { type: String, default: "", trim: true, maxlength: 2000 },
    leadType: { type: Number, default: 1, index: true },
    status: { type: String, enum: ["new", "contacted", "won", "lost"], default: "new", index: true },
    notes: { type: String, default: "", trim: true, maxlength: 1000 },
    eventTag: { type: String, default: "", trim: true, lowercase: true, maxlength: 80, index: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: "CompanyProfile", default: null, index: true },
    country: { type: String, default: "Unknown", trim: true, maxlength: 80 },
    createdAt: { type: Date, default: Date.now, index: true }
}, { timestamps: true });

protectContactData(digitalProfileLeadSchema);

const DigitalProfileLead = mongoose.model("DigitalProfileLead", digitalProfileLeadSchema);
export default DigitalProfileLead;
