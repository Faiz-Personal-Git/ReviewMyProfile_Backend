
import mongoose from "mongoose";
import { protectContactData } from "../utils/contactDataEncryption.js";

const orderLineItemSchema = new mongoose.Schema({
    productId: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
    planId: { type: mongoose.Schema.Types.ObjectId, ref: "Plan", default: null },
    quantity: { type: Number, required: true, min: 1, max: 99 },
    variant: { type: String, trim: true, default: "", maxlength: 80 },
    unitPrice: { type: Number, required: true, min: 0 },
    totalPrice: { type: Number, required: true, min: 0 }
}, { _id: false });

const orderSchema = new mongoose.Schema(
    {
        orderNumber: {
            type: String,
            required: [true, "Order number is required"],
            unique: true,
            trim: true
        },

        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        accountOwnerUserId: {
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

        productId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Product",
            default: null
        },

        packageId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Package",
            default: null,
            index: true
        },

        planId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Plan",
            default: null
        },

        lineItems: { type: [orderLineItemSchema], default: [] },

        renewalOfOrderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Order",
            default: null
        },

        billingType: {
            type: String,
            enum: ["one_time", "recurring"],
            required: true
        },

        quantity: {
            type: Number,
            default: 1,
            min: 1
        },

        unitPrice: {
            type: Number,
            required: true,
            min: 0
        },

        setupPrice: {
            type: Number,
            default: 0,
            min: 0
        },

        recurringPrice: {
            type: Number,
            default: 0,
            min: 0
        },

        taxAmount: {
            type: Number,
            default: 0,
            min: 0
        },

        discountAmount: {
            type: Number,
            default: 0,
            min: 0
        },

        couponId: { type: mongoose.Schema.Types.ObjectId, ref: "Coupon", default: null, index: true },
        couponCode: { type: String, trim: true, uppercase: true, default: "" },

        totalAmount: {
            type: Number,
            required: true,
            min: 0
        },

        currency: {
            type: String,
            default: "INR",
            uppercase: true
        },

        orderStatus: {
            type: String,
            enum: ["pending", "confirmed", "processing", "completed", "cancelled"],
            default: "pending"
        },

        paymentStatus: {
            type: String,
            enum: ["pending", "paid", "failed", "refunded", "partially_refunded"],
            default: "pending"
        },

        shippingStatus: {
            type: String,
            enum: ["pending", "processing", "shipped", "delivered", "cancelled"],
            default: "pending"
        },

        dashboardAccess: {
            type: Boolean,
            default: false
        },

        shippingAddressId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "ShippingAddress",
            default: null
        },

        shippingSnapshot: {
            fullName: { type: String, default: "" },
            phone: { type: String, default: "" },
            phoneCountryCode: { type: String, default: "+91" },
            email: { type: String, default: "" },
            addressLine1: { type: String, default: "" },
            addressLine2: { type: String, default: "" },
            city: { type: String, default: "" },
            state: { type: String, default: "" },
            country: { type: String, default: "India" },
            postalCode: { type: String, default: "" }
        }
    },
    {
        timestamps: true
    }
);

protectContactData(orderSchema);

const Order = mongoose.model("Order", orderSchema);

export default Order;
