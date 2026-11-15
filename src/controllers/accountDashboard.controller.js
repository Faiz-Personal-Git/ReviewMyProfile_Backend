import Product from "../models/product.model.js";
import Plan from "../models/plan.model.js";
import { getOwnedProductOrder } from "./googleReviewDashboard.controller.js";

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
        const products = await Product.find({ slug: { $in: Object.keys(dashboardBySlug) }, isActive: true }).lean();
        const eligible = await Promise.all(products.map(async (product) => {
            const order = await getOwnedProductOrder(req.user.id, product.slug);
            if (!order) return null;
            const plan = await Plan.findById(order.planId).select("recurringPrice billingInterval").lean();
            return { slug: product.slug, name: product.name, path: dashboardBySlug[product.slug], lastOrderAt: order.updatedAt, price: plan?.recurringPrice || 0, billingInterval: plan?.billingInterval || "monthly" };
        }));
        return res.status(200).json({ success: true, data: eligible.filter(Boolean).sort((a, b) => new Date(b.lastOrderAt) - new Date(a.lastOrderAt)) });
    } catch (error) { next(error); }
}
