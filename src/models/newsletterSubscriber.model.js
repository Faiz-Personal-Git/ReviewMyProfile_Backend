import mongoose from "mongoose";
import { randomBytes } from "node:crypto";

const newsletterSubscriberSchema = new mongoose.Schema({
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    isSubscribed: { type: Boolean, default: true, index: true },
    source: { type: String, default: "home-page", maxlength: 40 },
    lastSentAt: { type: Date, default: null },
    unsubscribeToken: { type: String, required: true, unique: true, default: () => randomBytes(24).toString("hex") },
}, { timestamps: true, collection: "newsletter_emails" });

newsletterSubscriberSchema.index({ email: 1 }, { unique: true });
newsletterSubscriberSchema.index({ isSubscribed: 1, createdAt: -1 });

export default mongoose.model("NewsletterSubscriber", newsletterSubscriberSchema);
