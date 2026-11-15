
import mongoose from "mongoose";

const scanLogSchema = new mongoose.Schema(
    {
        cardId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "ReviewCard",
            required: true
        },

        businessId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Business",
            default: null
        },

        scanType: {
            type: String,
            required: true,
            enum: ["nfc", "qr"]
        },

        sessionId: {
            type: String,
            trim: true,
            default: ""
        },

        deviceType: {
            type: String,
            enum: ["mobile", "tablet", "desktop", "unknown"],
            default: "unknown"
        },

        browser: {
            type: String,
            trim: true,
            default: ""
        },

        country: {
            type: String,
            trim: true,
            default: ""
        },

        city: {
            type: String,
            trim: true,
            default: ""
        },

        feedbackSubmitted: {
            type: Boolean,
            default: false
        },

        feedbackId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Feedback",
            default: null
        },

        scannedAt: {
            type: Date,
            default: Date.now
        }
    },
    {
        timestamps: true
    }
);

const ScanLog = mongoose.model("ScanLog", scanLogSchema);

export default ScanLog;
