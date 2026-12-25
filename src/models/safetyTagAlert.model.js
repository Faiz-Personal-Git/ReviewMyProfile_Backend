import mongoose from "mongoose";

const safetyTagAlertSchema = new mongoose.Schema(
    {
        tagId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "SafetyTag",
            required: true,
            index: true,
        },
        ownerUserId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },
        productSlug: {
            type: String,
            required: true,
            enum: ["family-safety-tag", "pet-safety-tag", "vehicle-safety-tag", "luggage-safety-tag"],
        },
        tagType: {
            type: String,
            required: true,
            enum: ["family", "pet", "vehicle", "luggage"],
            index: true,
        },
        alertType: {
            type: String,
            enum: ["relay_message", "location_ping"],
            default: "relay_message",
            index: true,
        },
        senderName: { type: String, default: "", trim: true, maxlength: 120 },
        senderPhone: { type: String, default: "", trim: true, maxlength: 40 },
        message: { type: String, default: "", trim: true, maxlength: 1000 },
        approxLocation: { type: String, default: "", trim: true, maxlength: 200 },
        latitude: { type: Number, default: null },
        longitude: { type: Number, default: null },
        isRead: { type: Boolean, default: false },
    },
    { timestamps: true }
);

safetyTagAlertSchema.index({ ownerUserId: 1, createdAt: -1 });

const SafetyTagAlert = mongoose.model("SafetyTagAlert", safetyTagAlertSchema);
export default SafetyTagAlert;
