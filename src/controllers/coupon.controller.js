import { createHash } from "node:crypto";
import PurchaseIntent from "../models/purchaseIntent.model.js";
import Product from "../models/product.model.js";
import { calculateCoupon, getValidCoupon } from "../services/coupon.service.js";

const hashToken = (token) => createHash("sha256").update(token).digest("hex");

async function loadCardPurchase(req, res) {
    const token = req.params.token;
    if (typeof token !== "string" || token.length < 32 || token.length > 100) {
        res.status(400).json({ success: false, message: "Purchase session is invalid or expired." });
        return null;
    }
    const intent = await PurchaseIntent.findOne({ tokenHash: hashToken(token), userId: req.user.id, expiresAt: { $gt: new Date() }, status: "pending" });
    if (!intent) {
        res.status(404).json({ success: false, message: "This checkout is no longer available for coupon changes." });
        return null;
    }
    if (intent.planId || intent.packageId || (intent.items || []).some((item) => item.planId)) {
        res.status(400).json({ success: false, message: "Coupons can only be used for one-time card purchases." });
        return null;
    }
    const requested = intent.items?.length ? intent.items : [{ productId: intent.productId, quantity: 1, variant: "" }];
    const items = await Promise.all(requested.map(async (item) => {
        const product = await Product.findOne({ _id: item.productId, isActive: true });
        return product ? { product, quantity: Number(item.quantity || 1), unitPrice: Number(product.price) } : null;
    }));
    if (items.some((item) => !item || !Number.isFinite(item.unitPrice) || item.unitPrice <= 0)) {
        res.status(400).json({ success: false, message: "A card in this order is no longer available." });
        return null;
    }
    return { intent, items };
}

export async function applyCoupon(req, res, next) {
    try {
        const purchase = await loadCardPurchase(req, res);
        if (!purchase) return;
        const coupon = await getValidCoupon(req.body?.code);
        const result = await calculateCoupon(coupon, purchase.items, req.user.id);
        purchase.intent.couponId = coupon._id;
        purchase.intent.couponCode = coupon.code;
        purchase.intent.discountAmount = result.discountAmount;
        await purchase.intent.save();
        res.json({ success: true, message: "Coupon applied.", data: result });
    } catch (error) {
        if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
        next(error);
    }
}

export async function removeCoupon(req, res, next) {
    try {
        const purchase = await loadCardPurchase(req, res);
        if (!purchase) return;
        purchase.intent.couponId = null;
        purchase.intent.couponCode = "";
        purchase.intent.discountAmount = 0;
        await purchase.intent.save();
        res.json({ success: true, message: "Coupon removed.", data: { discountAmount: 0 } });
    } catch (error) { next(error); }
}
