import mongoose from "mongoose";

const digitalProfileEventSchema = new mongoose.Schema({
    profileId: { type: mongoose.Schema.Types.ObjectId, ref: "DigitalProfile", required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    eventType: { type: String, enum: ["link_click", "cta_click", "vcard_download", "save", "lead"], required: true },
    eventKey: { type: String, trim: true, default: "", maxlength: 160 },
    sessionId: { type: String, trim: true, default: "" },
    country: { type: String, trim: true, default: "Unknown", maxlength: 80 },
    city: { type: String, trim: true, default: "Unknown", maxlength: 100 },
    occurredAt: { type: Date, default: Date.now, index: true }
}, { timestamps: true });

digitalProfileEventSchema.index({ profileId: 1, eventType: 1, occurredAt: -1 });

const DigitalProfileEvent = mongoose.model("DigitalProfileEvent", digitalProfileEventSchema);
export default DigitalProfileEvent;
