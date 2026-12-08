
import mongoose from "mongoose";

const planSchema = new mongoose.Schema(
    {
        packageId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Package",
            default: null,
            index: true
        },

        productId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Product",
            default: null
        },

        planName: {
            type: String,
            required: [true, "Plan name is required"],
            trim: true
        },

        planCode: {
            type: String,
            required: [true, "Plan code is required"],
            unique: true,
            lowercase: true,
            trim: true
        },

        billingType: {
            type: String,
            required: true,
            enum: ["one_time", "recurring"]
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

        billingInterval: {
            type: String,
            enum: ["monthly", "yearly", null],
            default: null
        },

        razorpayPlanId: {
            type: String,
            trim: true,
            default: ""
        },

        cardQuantity: {
            type: Number,
            default: 1,
            min: 1
        },

        dashboardAccess: {
            type: Boolean,
            default: false
        },

        features: [{
            type: String,
            trim: true
        }],

        isActive: {
            type: Boolean,
            default: true
        }
    },
    {
        timestamps: true
    }
);

const Plan = mongoose.model("Plan", planSchema);

export default Plan;
