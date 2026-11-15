
import mongoose from "mongoose";

const reviewCardSchema = new mongoose.Schema(
    {
        cardNumber: {
            type: String,
            required: [true, "Card number is required"],
            unique: true,
            trim: true
        },

        orderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Order",
            required: true
        },

        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        businessId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Business",
            default: null
        },

        planId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Plan",
            required: true
        },

        cardName: {
            type: String,
            trim: true,
            default: "Google Review Card"
        },

        cardType: {
            type: String,
            enum: ["google_review", "social_media"],
            default: "google_review"
        },

        cardDesign: {
            type: String,
            trim: true,
            default: ""
        },

        publicCode: {
            type: String,
            required: [true, "Public code is required"],
            unique: true,
            trim: true
        },

        nfcUid: {
            type: String,
            trim: true,
            default: null
        },

        qrCodeUrl: {
            type: String,
            trim: true,
            default: ""
        },

        destinationUrl: {
            type: String,
            trim: true,
            default: ""
        },

        status: {
            type: String,
            enum: [
                "pending",
                "programmed",
                "active",
                "inactive",
                "blocked",
                "lost",
                "replaced"
            ],
            default: "pending"
        },

        activatedAt: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true
    }
);

const ReviewCard = mongoose.model("ReviewCard", reviewCardSchema);

export default ReviewCard;
