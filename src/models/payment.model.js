
import mongoose from "mongoose";
import { protectContactData } from "../utils/contactDataEncryption.js";

const paymentSchema = new mongoose.Schema(
    {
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

        gateway: {
            type: String,
            required: [true, "Payment gateway is required"],
            enum: ["razorpay", "stripe", "paypal"]
        },

        gatewayOrderId: {
            type: String,
            trim: true,
            default: ""
        },

        transactionId: {
            type: String,
            trim: true,
            default: ""
        },

        amount: {
            type: Number,
            required: [true, "Payment amount is required"],
            min: 0
        },

        currency: {
            type: String,
            default: "INR",
            uppercase: true
        },

        paymentMethod: {
            type: String,
            trim: true,
            default: ""
        },

        status: {
            type: String,
            enum: ["created", "pending", "success", "failed", "refunded"],
            default: "created"
        },

        gatewayResponse: {
            type: mongoose.Schema.Types.Mixed,
            default: null
        },

        paidAt: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true
    }
);

protectContactData(paymentSchema);

const Payment = mongoose.model("Payment", paymentSchema);

export default Payment;
