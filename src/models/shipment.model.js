
import mongoose from "mongoose";

const shipmentSchema = new mongoose.Schema(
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

        shippingAddressId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "ShippingAddress",
            default: null
        },

        courierName: {
            type: String,
            trim: true,
            default: ""
        },

        trackingNumber: {
            type: String,
            trim: true,
            default: ""
        },

        trackingUrl: {
            type: String,
            trim: true,
            default: ""
        },

        shipmentStatus: {
            type: String,
            enum: [
                "pending",
                "processing",
                "shipped",
                "in_transit",
                "out_for_delivery",
                "delivered",
                "failed",
                "returned",
                "cancelled"
            ],
            default: "pending"
        },

        shippedAt: {
            type: Date,
            default: null
        },

        deliveredAt: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true
    }
);

const Shipment = mongoose.model("Shipment", shipmentSchema);

export default Shipment;