import mongoose from "mongoose";

const digitalProfileLeadSchema = new mongoose.Schema({
    profileId: { type: mongoose.Schema.Types.ObjectId, ref: "DigitalProfile", required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    message: { type: String, default: "", trim: true, maxlength: 2000 },
    country: { type: String, default: "Unknown", trim: true, maxlength: 80 },
    createdAt: { type: Date, default: Date.now, index: true }
}, { timestamps: true });

const DigitalProfileLead = mongoose.model("DigitalProfileLead", digitalProfileLeadSchema);
export default DigitalProfileLead;
