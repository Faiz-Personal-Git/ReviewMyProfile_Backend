import mongoose from "mongoose";

const couponSchema = new mongoose.Schema({
    code: { type: String, required: true, unique: true, uppercase: true, trim: true, minlength: 3, maxlength: 32, match: /^[A-Z0-9_-]+$/ },
    description: { type: String, trim: true, default: "", maxlength: 240 },
    discountType: { type: String, enum: ["percentage", "fixed"], required: true },
    discountValue: { type: Number, required: true, min: 0.01 },
    maxDiscountAmount: { type: Number, min: 0, default: 0 },
    applicability: { type: String, enum: ["all_products", "selected_products"], default: "all_products" },
    productIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "Product" }],
    minimumOrderAmount: { type: Number, min: 0, default: 0 },
    startsAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    usageLimit: { type: Number, min: 0, default: 0 },
    perUserLimit: { type: Number, min: 0, default: 0 },
    isActive: { type: Boolean, default: true },
}, { timestamps: true });

export default mongoose.model("Coupon", couponSchema);
