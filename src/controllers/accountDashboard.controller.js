import Product from "../models/product.model.js";
import Package from "../models/package.model.js";
import Plan from "../models/plan.model.js";
import { getOwnedProductOrder } from "./googleReviewDashboard.controller.js";
import Order from "../models/order.model.js";

const dashboardBySlug = {
    "google-review-card": "/dashboard/google-review",
    "social-media-card": "/dashboard/social-media",
    "creator-profile": "/dashboard/creator",
    "professional-profile": "/dashboard/professional",
    "business-profile": "/dashboard/business",
    "family-safety-tag": "/dashboard/safety-tags/family",
    "pet-safety-tag": "/dashboard/safety-tags/pet",
    "vehicle-safety-tag": "/dashboard/safety-tags/vehicle",
    "luggage-safety-tag": "/dashboard/safety-tags/luggage"
};

export async function getMyDashboards(req, res, next) {
    try {
        const packages = await Package.find({ slug: { $in: Object.keys(dashboardBySlug) }, isActive: true }).lean();
        const eligible = await Promise.all(packages.map(async (product) => {
            const order = await getOwnedProductOrder(req.user.id, product.slug);
            if (!order) return null;
            const plan = await Plan.findById(order.planId).select("recurringPrice billingInterval").lean();
            return { slug: product.slug, name: product.name, path: dashboardBySlug[product.slug], lastOrderAt: order.updatedAt, price: plan?.recurringPrice || 0, billingInterval: plan?.billingInterval || "monthly" };
        }));
        return res.status(200).json({ success: true, data: eligible.filter(Boolean).sort((a, b) => new Date(b.lastOrderAt) - new Date(a.lastOrderAt)) });
    } catch (error) { next(error); }
}

export async function getMyCardOrders(req, res, next) {
    try {
        const orders = await Order.find({ userId: req.user.id, billingType: "one_time", paymentStatus: "paid" })
            .populate("productId", "name slug image productType cardQuantity")
            .populate("planId", "planName cardQuantity")
            .populate("lineItems.productId", "name slug image productType cardQuantity")
            .populate("lineItems.planId", "planName cardQuantity")
            .sort({ updatedAt: -1 }).lean();
        const cards = orders.flatMap((order) => {
            const lines = order.lineItems?.length ? order.lineItems : [{ productId: order.productId, planId: order.planId, quantity: order.quantity || 1, variant: "", totalPrice: order.totalAmount }];
            return lines.map((line, index) => ({
                id: `${order._id}-${index}`,
                orderNumber: order.orderNumber,
                name: line.productId?.name || line.planId?.planName || "Blinq card",
                productSlug: line.productId?.slug || "",
                image: line.productId?.image || "",
                productType: line.productId?.productType || "",
                variant: line.variant || "",
                quantity: (line.quantity || 1) * (line.productId?.cardQuantity || line.planId?.cardQuantity || 1),
                purchasedAt: order.updatedAt,
                amount: line.totalPrice ?? order.totalAmount,
                currency: order.currency
            }));
        });
        return res.status(200).json({ success: true, data: cards });
    } catch (error) { next(error); }
}
