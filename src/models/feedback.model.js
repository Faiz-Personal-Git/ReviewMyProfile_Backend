
import mongoose from "mongoose";

const feedbackSchema = new mongoose.Schema(
    {
        businessId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Business",
            required: true
        },

        cardId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "ReviewCard",
            required: true
        },

        orderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Order",
            default: null
        },

        rating: {
            type: Number,
            required: [true, "Rating is required"],
            min: 1,
            max: 5
        },

        feedback: {
            type: String,
            trim: true,
            default: ""
        },

        googleReviewUrl: {
            type: String,
            trim: true,
            default: ""
        },

        submissionStatus: {
            type: String,
            enum: ["submitted", "failed"],
            default: "submitted"
        },

        copyStatus: {
            type: String,
            enum: ["pending", "success", "failed"],
            default: "pending"
        },

        googleRedirectedAt: {
            type: Date,
            default: null
        },

        reviewerName: {
            type: String,
            trim: true,
            default: "",
            maxlength: 120
        },

        moderationStatus: {
            type: String,
            enum: ["published", "pending", "flagged"],
            default: "published"
        },

        ownerReply: {
            type: String,
            trim: true,
            default: "",
            maxlength: 1500
        },

        repliedAt: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true
    }
);

const Feedback = mongoose.model("Feedback", feedbackSchema);

export default Feedback;