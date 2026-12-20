import mongoose from "mongoose";
import { protectContactData } from "../utils/contactDataEncryption.js";

const contactLeadSchema = new mongoose.Schema({
    name: { type: String, required: true, trim: true, maxlength: 120 },
    // These values are encrypted by protectContactData, so cleartext length
    // limits belong in the controller before the encryption setter runs.
    email: { type: String, required: true, trim: true, lowercase: true },
    phone: { type: String, required: true, trim: true },
    phoneCountryCode: { type: String, required: true, trim: true, default: "+91" },
    message: { type: String, required: true, trim: true, maxlength: 3000 },
    notificationStatus: { type: String, enum: ["pending", "sent", "failed"], default: "pending", index: true },
    notificationError: { type: String, default: "", maxlength: 500 },
    emailSentAt: { type: Date, default: null },
}, { timestamps: true, collection: "contact_leads" });

contactLeadSchema.index({ createdAt: -1 });
protectContactData(contactLeadSchema);

export default mongoose.model("ContactLead", contactLeadSchema);
