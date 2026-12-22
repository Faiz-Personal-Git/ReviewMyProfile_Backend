import mongoose from "mongoose";
import Order from "../models/order.model.js";
import Shipment from "../models/shipment.model.js";

const shipmentStatuses = ["pending", "processing", "shipped", "in_transit", "out_for_delivery", "delivered", "failed", "returned", "cancelled"];
const orderStatuses = ["pending", "confirmed", "processing", "completed", "cancelled"];
const orderShippingStatus = { pending: "pending", processing: "processing", shipped: "shipped", in_transit: "shipped", out_for_delivery: "shipped", delivered: "delivered", failed: "cancelled", returned: "cancelled", cancelled: "cancelled" };

export async function getAdminOrders(req, res, next) {
    try {
        const orders = await Order.find({ renewalOfOrderId: null, $or: [{ billingType: "recurring" }, { billingType: "one_time", paymentStatus: "paid" }] })
            .populate("userId", "name email phone")
            .populate("planId", "planName recurringPrice billingInterval")
            .populate("productId", "name slug image")
            .populate("packageId", "name slug")
            .populate("lineItems.productId", "name slug image")
            .populate("lineItems.planId", "planName")
            .sort({ createdAt: -1 }).limit(250);
        const ids = orders.map((order) => order._id);
        const shipments = await Shipment.find({ orderId: { $in: ids } }).lean();
        const shipmentByOrder = new Map(shipments.map((shipment) => [shipment.orderId.toString(), shipment]));
        return res.status(200).json({ success: true, data: orders.map((order) => ({ ...order.toObject({ getters: true }), shipment: shipmentByOrder.get(order._id.toString()) || null })) });
    } catch (error) { next(error); }
}

export async function updateAdminOrder(req, res, next) {
    try {
        const { id } = req.params;
        if (!mongoose.isValidObjectId(id)) return res.status(400).json({ success: false, message: "Invalid order ID." });
        const { orderStatus, shipmentStatus, courierName, trackingNumber, trackingUrl } = req.body || {};
        if ([orderStatus, shipmentStatus, courierName, trackingNumber, trackingUrl].every((value) => value === undefined)) {
            return res.status(400).json({ success: false, message: "Provide an order or shipping update." });
        }
        if (orderStatus !== undefined && !orderStatuses.includes(orderStatus)) return res.status(400).json({ success: false, message: "Choose a valid order status." });
        if (shipmentStatus !== undefined && !shipmentStatuses.includes(shipmentStatus)) return res.status(400).json({ success: false, message: "Choose a valid shipping status." });
        const trackingData = {};
        for (const [key, value] of Object.entries({ courierName, trackingNumber, trackingUrl })) {
            if (value !== undefined && (typeof value !== "string" || value.trim().length > 300)) return res.status(400).json({ success: false, message: "Shipping detail fields must be 300 characters or fewer." });
            if (value !== undefined) trackingData[key] = value.trim();
        }
        if (trackingData.trackingUrl) {
            try {
                const url = new URL(trackingData.trackingUrl);
                if (!["https:", "http:"].includes(url.protocol)) throw new Error();
            } catch { return res.status(400).json({ success: false, message: "Tracking URL must be a valid HTTP or HTTPS link." }); }
        }

        const order = await Order.findById(id);
        if (!order) return res.status(404).json({ success: false, message: "Order was not found." });
        if (orderStatus !== undefined) order.orderStatus = orderStatus;
        if (shipmentStatus !== undefined) order.shippingStatus = orderShippingStatus[shipmentStatus];
        await order.save();

        let shipment = await Shipment.findOne({ orderId: order._id });
        if (!shipment) shipment = new Shipment({ orderId: order._id, userId: order.userId, shippingAddressId: order.shippingAddressId });
        Object.assign(shipment, trackingData);
        if (shipmentStatus !== undefined) {
            shipment.shipmentStatus = shipmentStatus;
            if (["shipped", "in_transit", "out_for_delivery"].includes(shipmentStatus) && !shipment.shippedAt) shipment.shippedAt = new Date();
            if (shipmentStatus === "delivered" && !shipment.deliveredAt) shipment.deliveredAt = new Date();
        }
        await shipment.save();
        return res.status(200).json({ success: true, message: "Order and shipping details updated.", data: { orderId: order._id, orderStatus: order.orderStatus, shippingStatus: order.shippingStatus, shipment } });
    } catch (error) { next(error); }
}
