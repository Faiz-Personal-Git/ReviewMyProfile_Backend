import Coupon from "../models/coupon.model.js";
import CouponRedemption from "../models/couponRedemption.model.js";

export async function calculateCoupon(coupon, items, userId) {
    if (!coupon || !coupon.isActive) throw Object.assign(new Error("This coupon is not available."), { statusCode: 400 });
    const now = new Date();
    if (coupon.startsAt && coupon.startsAt > now) throw Object.assign(new Error("This coupon is not active yet."), { statusCode: 400 });
    if (coupon.expiresAt && coupon.expiresAt < now) throw Object.assign(new Error("This coupon has expired."), { statusCode: 400 });

    const subtotal = items.reduce((sum, item) => sum + Number(item.unitPrice) * Number(item.quantity), 0);
    if (subtotal < Number(coupon.minimumOrderAmount || 0)) {
        throw Object.assign(new Error(`This coupon requires a minimum order of ₹${Number(coupon.minimumOrderAmount).toLocaleString("en-IN")}.`), { statusCode: 400 });
    }

    const productIds = new Set((coupon.productIds || []).map((id) => id.toString()));
    const eligibleSubtotal = items.reduce((sum, item) => {
        const eligible = coupon.applicability === "all_products" || productIds.has(item.product._id.toString());
        return sum + (eligible ? Number(item.unitPrice) * Number(item.quantity) : 0);
    }, 0);
    if (eligibleSubtotal <= 0) throw Object.assign(new Error("This coupon does not apply to the cards in your order."), { statusCode: 400 });

    if (coupon.usageLimit > 0) {
        const count = await CouponRedemption.countDocuments({ couponId: coupon._id });
        if (count >= coupon.usageLimit) throw Object.assign(new Error("This coupon has reached its usage limit."), { statusCode: 400 });
    }
    if (coupon.perUserLimit > 0) {
        const count = await CouponRedemption.countDocuments({ couponId: coupon._id, userId });
        if (count >= coupon.perUserLimit) throw Object.assign(new Error("You have already used this coupon the maximum number of times."), { statusCode: 400 });
    }

    const rawDiscount = coupon.discountType === "percentage"
        ? eligibleSubtotal * Number(coupon.discountValue) / 100
        : Number(coupon.discountValue);
    const cappedDiscount = coupon.discountType === "percentage" && Number(coupon.maxDiscountAmount) > 0
        ? Math.min(rawDiscount, Number(coupon.maxDiscountAmount))
        : rawDiscount;
    const discountAmount = Math.min(eligibleSubtotal, Math.round(cappedDiscount * 100) / 100);
    return {
        couponId: coupon._id,
        code: coupon.code,
        subtotal,
        eligibleSubtotal,
        discountAmount,
        totalAmount: Math.max(0, Math.round((subtotal - discountAmount) * 100) / 100),
    };
}

export async function getValidCoupon(code) {
    const normalized = typeof code === "string" ? code.trim().toUpperCase() : "";
    if (!/^[A-Z0-9_-]{3,32}$/.test(normalized)) {
        throw Object.assign(new Error("Enter a valid coupon code."), { statusCode: 400 });
    }
    const coupon = await Coupon.findOne({ code: normalized });
    if (!coupon) throw Object.assign(new Error("We couldn’t find that coupon code."), { statusCode: 404 });
    return coupon;
}

export async function recordCouponRedemption(order) {
    if (!order?.couponId || !order?.couponCode || Number(order.discountAmount) <= 0) return;
    try {
        const result = await CouponRedemption.updateOne(
            { orderId: order._id },
            { $setOnInsert: { couponId: order.couponId, userId: order.userId, orderId: order._id, code: order.couponCode, discountAmount: order.discountAmount } },
            { upsert: true }
        );
        return result.upsertedCount > 0;
    } catch (error) {
        if (error.code === 11000) return false;
        throw error;
    }
}
