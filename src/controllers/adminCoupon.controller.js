import mongoose from "mongoose";
import Coupon from "../models/coupon.model.js";
import CouponRedemption from "../models/couponRedemption.model.js";
import Product from "../models/product.model.js";

const cleanCouponInput = async (body = {}) => {
    const code = String(body.code || "").trim().toUpperCase();
    const discountType = body.discountType;
    const discountValue = Number(body.discountValue);
    const applicability = body.applicability || "all_products";
    const productIds = Array.isArray(body.productIds) ? [...new Set(body.productIds.map(String))] : [];
    const minimumOrderAmount = Number(body.minimumOrderAmount || 0);
    const maxDiscountAmount = Number(body.maxDiscountAmount || 0);
    const usageLimit = Number(body.usageLimit || 0);
    const perUserLimit = Number(body.perUserLimit || 0);
    const startsAt = body.startsAt ? new Date(body.startsAt) : null;
    const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;
    if (!/^[A-Z0-9_-]{3,32}$/.test(code)) throw Object.assign(new Error("Coupon codes must be 3–32 letters, numbers, hyphens or underscores."), { statusCode: 400 });
    if (!["percentage", "fixed"].includes(discountType) || !Number.isFinite(discountValue) || discountValue <= 0 || (discountType === "percentage" && discountValue > 100)) throw Object.assign(new Error("Enter a valid discount type and value."), { statusCode: 400 });
    if (!["all_products", "selected_products"].includes(applicability)) throw Object.assign(new Error("Choose which cards this coupon applies to."), { statusCode: 400 });
    if (applicability === "selected_products" && (!productIds.length || productIds.some((id) => !mongoose.isValidObjectId(id)))) throw Object.assign(new Error("Choose at least one valid card product."), { statusCode: 400 });
    for (const [label, value] of [["minimum order amount", minimumOrderAmount], ["maximum discount", maxDiscountAmount], ["usage limit", usageLimit], ["per-customer limit", perUserLimit]]) {
        if (!Number.isFinite(value) || value < 0 || (!Number.isInteger(value) && ["usage limit", "per-customer limit"].includes(label))) throw Object.assign(new Error(`Enter a valid ${label}.`), { statusCode: 400 });
    }
    if (startsAt && Number.isNaN(startsAt.getTime())) throw Object.assign(new Error("Enter a valid start date."), { statusCode: 400 });
    if (expiresAt && Number.isNaN(expiresAt.getTime())) throw Object.assign(new Error("Enter a valid expiry date."), { statusCode: 400 });
    if (startsAt && expiresAt && startsAt >= expiresAt) throw Object.assign(new Error("Expiry must be after the start date."), { statusCode: 400 });
    if (productIds.length) {
        const productCount = await Product.countDocuments({ _id: { $in: productIds } });
        if (productCount !== productIds.length) throw Object.assign(new Error("One or more selected card products no longer exist."), { statusCode: 400 });
    }
    return {
        code, description: String(body.description || "").trim().slice(0, 240), discountType, discountValue,
        maxDiscountAmount: discountType === "percentage" ? maxDiscountAmount : 0,
        applicability, productIds: applicability === "selected_products" ? productIds : [],
        minimumOrderAmount, startsAt, expiresAt, usageLimit, perUserLimit,
        isActive: body.isActive !== false,
    };
};

async function sendCoupons(res, filter = {}) {
    const coupons = await Coupon.find(filter).populate("productIds", "name slug").sort({ updatedAt: -1 }).lean();
    const ids = coupons.map((coupon) => coupon._id);
    const counts = await CouponRedemption.aggregate([{ $match: { couponId: { $in: ids } } }, { $group: { _id: "$couponId", count: { $sum: 1 } } }]);
    const countMap = new Map(counts.map((item) => [item._id.toString(), item.count]));
    res.json({ success: true, data: coupons.map((coupon) => ({ ...coupon, usedCount: countMap.get(coupon._id.toString()) || 0 })) });
}

export async function listAdminCoupons(req, res, next) {
    try { await sendCoupons(res); } catch (error) { next(error); }
}

export async function createAdminCoupon(req, res, next) {
    try {
        const coupon = await Coupon.create(await cleanCouponInput(req.body));
        res.status(201).json({ success: true, message: "Coupon created.", data: coupon });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ success: false, message: "That coupon code already exists." });
        if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
        next(error);
    }
}

export async function updateAdminCoupon(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid coupon ID." });
        const coupon = await Coupon.findByIdAndUpdate(req.params.id, { $set: await cleanCouponInput(req.body) }, { new: true, runValidators: true }).populate("productIds", "name slug");
        if (!coupon) return res.status(404).json({ success: false, message: "Coupon not found." });
        res.json({ success: true, message: "Coupon updated.", data: coupon });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ success: false, message: "That coupon code already exists." });
        if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
        next(error);
    }
}

export async function deleteAdminCoupon(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid coupon ID." });
        const coupon = await Coupon.findById(req.params.id);
        if (!coupon) return res.status(404).json({ success: false, message: "Coupon not found." });
        const hasRedemptions = await CouponRedemption.exists({ couponId: coupon._id });
        if (hasRedemptions) {
            coupon.isActive = false;
            await coupon.save();
            return res.json({ success: true, message: "Coupon has purchase history, so it was deactivated instead of deleted." });
        }
        await coupon.deleteOne();
        res.json({ success: true, message: "Coupon deleted." });
    } catch (error) { next(error); }
}
