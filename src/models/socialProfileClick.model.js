import mongoose from "mongoose";

const socialProfileClickSchema = new mongoose.Schema({
    cardId: { type: mongoose.Schema.Types.ObjectId, ref: "ReviewCard", required: true, index: true },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    linkId: { type: mongoose.Schema.Types.ObjectId, required: true },
    platform: { type: String, required: true, trim: true },
    url: { type: String, required: true, trim: true },
    sessionId: { type: String, trim: true, default: "" },
    deviceType: { type: String, enum: ["mobile", "tablet", "desktop", "unknown"], default: "unknown" },
    browser: { type: String, trim: true, default: "" },
    clickedAt: { type: Date, default: Date.now, index: true }
}, { timestamps: true });

const SocialProfileClick = mongoose.model("SocialProfileClick", socialProfileClickSchema);
export default SocialProfileClick;
