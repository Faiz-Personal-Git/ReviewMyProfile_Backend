import mongoose from "mongoose";

const profileBookingSchema = new mongoose.Schema(
    {
        profileId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "DigitalProfile",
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
            enum: ["creator-profile", "professional-profile", "business-profile"],
            index: true,
        },
        profileSlug: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
        },
        visitorName: { type: String, required: true, trim: true, maxlength: 120 },
        visitorPhone: { type: String, required: true, trim: true, maxlength: 40 },
        visitorEmail: { type: String, default: "", trim: true, lowercase: true, maxlength: 254 },
        service: { type: String, default: "", trim: true, maxlength: 160 },
        date: { type: String, required: true, trim: true, match: /^\d{4}-\d{2}-\d{2}$/ },
        slot: { type: String, required: true, trim: true, maxlength: 40 },
        durationMinutes: { type: Number, default: 30, min: 5, max: 480 },
        notes: { type: String, default: "", trim: true, maxlength: 1000 },
        status: {
            type: String,
            enum: ["pending", "confirmed", "cancelled", "completed"],
            default: "pending",
            index: true,
        },
    },
    { timestamps: true }
);

profileBookingSchema.index({ profileId: 1, date: 1, slot: 1 });
profileBookingSchema.index({ ownerUserId: 1, createdAt: -1 });

const ProfileBooking = mongoose.model("ProfileBooking", profileBookingSchema);
export default ProfileBooking;
