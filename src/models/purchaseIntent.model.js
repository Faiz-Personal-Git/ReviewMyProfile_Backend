import mongoose from "mongoose";

const purchaseIntentItemSchema = new mongoose.Schema({
    productId: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
    planId: { type: mongoose.Schema.Types.ObjectId, ref: "Plan", default: null },
    couponId: { type: mongoose.Schema.Types.ObjectId, ref: "Coupon", default: null },
    couponCode: { type: String, trim: true, uppercase: true, default: "" },
    discountAmount: { type: Number, min: 0, default: 0 },
    quantity: { type: Number, required: true, min: 1, max: 99, default: 1 },
    variant: { type: String, trim: true, default: "", maxlength: 80 }
}, { _id: false });

const purchaseIntentSchema = new mongoose.Schema({
    tokenHash: { type: String, required: true, unique: true, select: false },
    productId: { type: mongoose.Schema.Types.ObjectId, ref: "Product", default: null, index: true },
    packageId: { type: mongoose.Schema.Types.ObjectId, ref: "Package", default: null, index: true },
    planId: { type: mongoose.Schema.Types.ObjectId, ref: "Plan", default: null },
    items: { type: [purchaseIntentItemSchema], default: [] },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", default: null },
    gatewayOrderId: { type: String, trim: true, default: "" },
    status: { type: String, enum: ["pending", "checkout_creating", "checkout_created", "completed", "cancelled", "expired"], default: "pending", index: true },
    expiresAt: { type: Date, required: true, index: { expires: 0 } }
}, { timestamps: true });

const PurchaseIntent = mongoose.model("PurchaseIntent", purchaseIntentSchema);
export default PurchaseIntent;
