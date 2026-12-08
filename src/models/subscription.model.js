
import mongoose from "mongoose";

const subscriptionSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        beneficiaryUserId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
            index: true
        },

        businessId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Business",
            default: null
        },

        orderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Order",
            required: true
        },

        planId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Plan",
            required: true
        },

        gateway: {
            type: String,
            enum: ["razorpay", "stripe", "paypal"],
            default: "razorpay"
        },

        gatewaySubscriptionId: {
            type: String,
            trim: true,
            default: ""
        },

        status: {
            type: String,
            enum: [
                "created",
                "authenticated",
                "active",
                "past_due",
                "halted",
                "paused",
                "cancelled",
                "expired"
            ],
            default: "created"
        },

        startDate: {
            type: Date,
            default: null
        },

        currentPeriodStart: {
            type: Date,
            default: null
        },

        currentPeriodEnd: {
            type: Date,
            default: null
        },

        nextBillingDate: {
            type: Date,
            default: null
        },

        cancelAtPeriodEnd: {
            type: Boolean,
            default: false
        },

        cancelledAt: {
            type: Date,
            default: null
        },
        endedAt: {
            type: Date,
            default: null
        },
        lastWebhookAt: {
            type: Date,
            default: null
        },
        lastWebhookEvent: {
            type: String,
            trim: true,
            default: ""
        }
    },
    {
        timestamps: true
    }
);

const Subscription = mongoose.model("Subscription", subscriptionSchema);

export default Subscription;
