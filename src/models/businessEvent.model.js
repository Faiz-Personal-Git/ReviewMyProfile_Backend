import mongoose from "mongoose";

const businessEventSchema = new mongoose.Schema(
    {
        companyId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "CompanyProfile",
            required: true,
            index: true,
        },
        ownerUserId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },
        name: { type: String, required: true, trim: true, maxlength: 140 },
        tag: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
            maxlength: 80,
            match: /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/,
        },
        location: { type: String, default: "", trim: true, maxlength: 160 },
        startDate: { type: String, default: "", trim: true, maxlength: 20 },
        endDate: { type: String, default: "", trim: true, maxlength: 20 },
        budget: { type: Number, default: 0, min: 0 },
        notes: { type: String, default: "", trim: true, maxlength: 1000 },
        isActive: { type: Boolean, default: true },
    },
    { timestamps: true }
);

businessEventSchema.index({ companyId: 1, tag: 1 }, { unique: true });

const BusinessEvent = mongoose.model("BusinessEvent", businessEventSchema);
export default BusinessEvent;
