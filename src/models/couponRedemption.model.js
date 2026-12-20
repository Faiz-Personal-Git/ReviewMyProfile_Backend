import mongoose from "mongoose";

const couponRedemptionSchema = new mongoose.Schema({
    couponId: { type: mongoose.Schema.Types.ObjectId, ref: "Coupon", required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true, unique: true },
    code: { type: String, required: true, uppercase: true, trim: true },
    discountAmount: { type: Number, required: true, min: 0 },
}, { timestamps: true });

couponRedemptionSchema.index({ couponId: 1, userId: 1 });

export default mongoose.model("CouponRedemption", couponRedemptionSchema);
