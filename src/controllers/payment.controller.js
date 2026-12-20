import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import mongoose from "mongoose";
import { configuration } from "../config/configuration.js";
import Order from "../models/order.model.js";
import Payment from "../models/payment.model.js";
import Plan from "../models/plan.model.js";
import Product from "../models/product.model.js";
import Package from "../models/package.model.js";
import Subscription from "../models/subscription.model.js";
import User from "../models/user.model.js";
import { getOwnedProductOrder } from "./googleReviewDashboard.controller.js";
import ReviewCard from "../models/reviewCard.model.js";
import BusinessTeamMember from "../models/businessTeamMember.model.js";
import PurchaseIntent from "../models/purchaseIntent.model.js";
import ShippingAddress from "../models/shippingAddress.model.js";
import { createShippingSnapshot } from "../services/shippingAddress.service.js";
import Coupon from "../models/coupon.model.js";
import { calculateCoupon, recordCouponRedemption } from "../services/coupon.service.js";

const MAX_SUBSCRIPTION_BILLING_CYCLES = 1200;

async function razorpayRequest(path, { method = "GET", body } = {}) {
    const { razorpayKeyId, razorpayKeySecret } = configuration;
    if (!razorpayKeyId || !razorpayKeySecret) {
        const error = new Error("Razorpay is not configured. Add the backend test key ID and secret.");
        error.statusCode = 503;
        throw error;
    }
    const authorization = Buffer.from(`${razorpayKeyId}:${razorpayKeySecret}`).toString("base64");
    const response = await fetch(`https://api.razorpay.com/v1${path}`, {
        method,
        headers: { Authorization: `Basic ${authorization}`, "Content-Type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(15000)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
        const error = new Error(result?.error?.description || "Razorpay could not process this request.");
        error.statusCode = response.status >= 500 ? 502 : 400;
        throw error;
    }
    return result;
}

async function ensureRazorpayPlan(plan, product) {
    if (plan.razorpayPlanId) return plan.razorpayPlanId;
    if (plan.billingType !== "recurring" || !plan.billingInterval || plan.recurringPrice <= 0) {
        const error = new Error("This plan is not configured as a paid recurring plan.");
        error.statusCode = 400;
        throw error;
    }
    const gatewayPlan = await razorpayRequest("/plans", {
        method: "POST",
        body: {
            period: plan.billingInterval,
            interval: 1,
            item: {
                name: plan.planName,
                amount: Math.round(plan.recurringPrice * 100),
                currency: "INR",
                description: `${product.name} subscription`
            },
            notes: { planCode: plan.planCode, productSlug: product.slug }
        }
    });
    plan.razorpayPlanId = gatewayPlan.id;
    await plan.save();
    return gatewayPlan.id;
}

export async function createSubscriptionCheckout(req, res, next) {
    let order;
    let subscription;
    let createdOrder = false;
    let purchaseIntent;
    try {
        const { beneficiaryUserId, purchaseToken } = req.body || {};
        let { planId } = req.body || {};
        if (purchaseToken !== undefined) {
            if (typeof purchaseToken !== "string" || purchaseToken.length < 32 || purchaseToken.length > 100) return res.status(400).json({ success: false, message: "Purchase session is invalid or expired." });
            purchaseIntent = await PurchaseIntent.findOne({ tokenHash: createHash("sha256").update(purchaseToken).digest("hex"), userId: req.user.id, status: { $in: ["pending", "checkout_created"] }, expiresAt: { $gt: new Date() } });
            if (!purchaseIntent) return res.status(404).json({ success: false, message: "Purchase session is invalid, expired, or unavailable." });
            planId = purchaseIntent.planId;
            if (purchaseIntent.status === "checkout_created" && purchaseIntent.gatewayOrderId && purchaseIntent.orderId) {
                const prior = await Subscription.findOne({ orderId: purchaseIntent.orderId, userId: req.user.id, gatewaySubscriptionId: purchaseIntent.gatewayOrderId });
                if (prior) {
                    const [plan, product, user] = await Promise.all([
                        Plan.findById(purchaseIntent.planId), Package.findById(purchaseIntent.packageId), User.findById(req.user.id).select("name email")
                    ]);
                    if (plan && product && user) return res.status(200).json({ success: true, data: { keyId: configuration.razorpayKeyId, subscriptionId: purchaseIntent.gatewayOrderId, planName: plan.planName, productName: product.name, amount: plan.recurringPrice, currency: "INR", customer: { name: user.name, email: user.email } } });
                }
            }
            if (purchaseIntent.status !== "pending") return res.status(409).json({ success: false, message: "Checkout is already being prepared. Please retry in a moment." });
            purchaseIntent = await PurchaseIntent.findOneAndUpdate({ _id: purchaseIntent._id, status: "pending" }, { $set: { status: "checkout_creating" } }, { new: true });
            if (!purchaseIntent) return res.status(409).json({ success: false, message: "Checkout is already being prepared. Please retry in a moment." });
        }
        if (!mongoose.isValidObjectId(planId)) {
            return res.status(400).json({ success: false, message: "Choose a valid subscription plan." });
        }
        const plan = await Plan.findOne({ _id: planId, isActive: true });
        if (!plan || plan.billingType !== "recurring") {
            return res.status(404).json({ success: false, message: "Subscription plan was not found." });
        }
        const product = plan.packageId
            ? await Package.findOne({ _id: plan.packageId, isActive: true })
            : await Product.findOne({ _id: plan.productId, isActive: true });
        const user = await User.findById(req.user.id).select("name email accountType");
        if (!product || !user) return res.status(404).json({ success: false, message: "Product or account was not found." });

        let beneficiary = null;
        if (beneficiaryUserId) {
            if (product.slug !== "business-profile" || user.accountType !== "business_owner") return res.status(403).json({ success: false, message: "Only a Business Profile owner can subscribe a team member." });
            const member = await BusinessTeamMember.findOne({ ownerUserId: user._id, employeeUserId: beneficiaryUserId, status: { $ne: "suspended" } });
            if (!member) return res.status(404).json({ success: false, message: "This employee is not part of your business team." });
            beneficiary = await User.findOne({ _id: member.employeeUserId, accountType: "business_employee", parentBusinessOwnerId: user._id }).select("name email");
            if (!beneficiary) return res.status(404).json({ success: false, message: "Employee account was not found." });
        }
        const account = beneficiary || user;

        if (purchaseIntent?.gatewayOrderId && purchaseIntent.orderId) {
            const previous = await Subscription.findOne({ orderId: purchaseIntent.orderId, userId: req.user.id, gatewaySubscriptionId: purchaseIntent.gatewayOrderId });
            if (previous) return res.status(200).json({ success: true, data: { keyId: configuration.razorpayKeyId, subscriptionId: purchaseIntent.gatewayOrderId, planName: plan.planName, productName: product.name, amount: plan.recurringPrice, currency: "INR", customer: { name: user.name, email: user.email } } });
        }

        const ownerFilter = plan.packageId ? { packageId: product._id } : { productId: product._id };
        const existingOrders = await Order.find({ userId: account._id, ...ownerFilter }).sort({ createdAt: -1 });
        if (existingOrders.length) {
            const existingSubscription = await Subscription.findOne({
                userId: user._id,
                ...(beneficiary ? { beneficiaryUserId: beneficiary._id } : { beneficiaryUserId: null }),
                orderId: { $in: existingOrders.map((item) => item._id) },
                status: { $in: ["authenticated", "active"] }
            }).select("_id").lean();
            if (existingSubscription) {
                return res.status(409).json({ success: false, message: `You already have an active ${product.name} subscription.` });
            }
        }

        const gatewayPlanId = await ensureRazorpayPlan(plan, product);
        const cards = await ReviewCard.find({ userId: account._id, orderId: { $in: existingOrders.map((item) => item._id) } }).select("orderId").sort({ createdAt: -1 });
        const cardOrderIds = new Set(cards.map((card) => card.orderId.toString()));
        // Renewals stay attached to the existing physical card order. That keeps
        // its business profile, QR code, scan history, and shipping state intact.
        order = existingOrders.find((item) => item.businessId && cardOrderIds.has(item._id.toString()))
            || existingOrders.find((item) => cardOrderIds.has(item._id.toString()))
            || existingOrders.find((item) => item.businessId)
            || existingOrders[0];
        if (!order) {
            order = await Order.create({
                orderNumber: `RMP-${Date.now()}-${randomBytes(3).toString("hex").toUpperCase()}`,
                userId: account._id,
                ...(beneficiary ? { accountOwnerUserId: user._id } : {}),
                ...(plan.packageId ? { packageId: product._id } : { productId: product._id }),
                planId: plan._id,
                billingType: "recurring",
                quantity: 1,
                unitPrice: plan.recurringPrice,
                recurringPrice: plan.recurringPrice,
                totalAmount: plan.recurringPrice,
                currency: "INR",
                dashboardAccess: false
            });
            createdOrder = true;
        }
        subscription = await Subscription.create({ userId: user._id, ...(beneficiary ? { beneficiaryUserId: beneficiary._id } : {}), orderId: order._id, planId: plan._id });
        const gatewaySubscription = await razorpayRequest("/subscriptions", {
            method: "POST",
            body: {
                plan_id: gatewayPlanId,
                total_count: MAX_SUBSCRIPTION_BILLING_CYCLES,
                quantity: 1,
                customer_notify: true,
                notes: { orderId: order._id.toString(), userId: user._id.toString(), beneficiaryUserId: beneficiary?._id.toString() || "", productSlug: product.slug }
            }
        });
        subscription.gatewaySubscriptionId = gatewaySubscription.id;
        await subscription.save();
        if (purchaseIntent) {
            purchaseIntent.orderId = order._id;
            purchaseIntent.gatewayOrderId = gatewaySubscription.id;
            purchaseIntent.status = "checkout_created";
            await purchaseIntent.save();
        }
        await Payment.create({
            orderId: order._id,
            userId: user._id,
            gateway: "razorpay",
            gatewayOrderId: gatewaySubscription.id,
            amount: plan.recurringPrice,
            currency: "INR",
            status: "pending",
            gatewayResponse: { subscriptionId: gatewaySubscription.id }
        });

        return res.status(201).json({
            success: true,
            data: {
                keyId: configuration.razorpayKeyId,
                subscriptionId: gatewaySubscription.id,
                planName: plan.planName,
                productName: product.name,
                amount: plan.recurringPrice,
                currency: "INR",
                customer: { name: user.name, email: user.email }
            }
        });
    } catch (error) {
        if (purchaseIntent?.status === "checkout_creating") await PurchaseIntent.updateOne({ _id: purchaseIntent._id, status: "checkout_creating" }, { $set: { status: "pending" } }).catch(() => {});
        if (subscription) await Subscription.deleteOne({ _id: subscription._id }).catch(() => {});
        if (createdOrder && order) await Order.deleteOne({ _id: order._id }).catch(() => {});
        next(error);
    }
}

export async function verifySubscriptionCheckout(req, res, next) {
    try {
        const { razorpay_payment_id: paymentId, razorpay_subscription_id: gatewaySubscriptionId, razorpay_signature: signature } = req.body || {};
        if (![paymentId, gatewaySubscriptionId, signature].every((value) => typeof value === "string" && value.length > 0)) {
            return res.status(400).json({ success: false, message: "Razorpay payment verification details are incomplete." });
        }
        const subscription = await Subscription.findOne({ gatewaySubscriptionId, userId: req.user.id });
        if (!subscription) return res.status(404).json({ success: false, message: "Matching subscription was not found." });

        const expected = createHmac("sha256", configuration.razorpayKeySecret)
            .update(`${paymentId}|${gatewaySubscriptionId}`)
            .digest("hex");
        const receivedBuffer = Buffer.from(signature);
        const expectedBuffer = Buffer.from(expected);
        if (receivedBuffer.length !== expectedBuffer.length || !timingSafeEqual(receivedBuffer, expectedBuffer)) {
            return res.status(400).json({ success: false, message: "Payment signature could not be verified." });
        }

        const gatewaySubscription = await razorpayRequest(`/subscriptions/${encodeURIComponent(gatewaySubscriptionId)}`);
        subscription.status = ["authenticated", "active"].includes(gatewaySubscription.status)
            ? gatewaySubscription.status
            : "created";
        subscription.startDate = gatewaySubscription.start_at ? new Date(gatewaySubscription.start_at * 1000) : new Date();
        subscription.currentPeriodStart = gatewaySubscription.current_start ? new Date(gatewaySubscription.current_start * 1000) : null;
        subscription.currentPeriodEnd = gatewaySubscription.current_end ? new Date(gatewaySubscription.current_end * 1000) : null;
        subscription.nextBillingDate = subscription.currentPeriodEnd;
        await subscription.save();

        const order = await Order.findById(subscription.orderId);
        const dashboardAccess = ["authenticated", "active"].includes(gatewaySubscription.status);
        if (dashboardAccess && order) {
            if (order.orderStatus === "pending") order.orderStatus = "confirmed";
            order.dashboardAccess = true;
            if (gatewaySubscription.status === "active") order.paymentStatus = "paid";
            await order.save();
        }
        await Payment.findOneAndUpdate(
            { orderId: subscription.orderId, gatewayOrderId: gatewaySubscriptionId },
            { transactionId: paymentId, status: dashboardAccess ? "success" : "pending", paidAt: dashboardAccess ? new Date() : null, gatewayResponse: gatewaySubscription }
        );
        if (dashboardAccess && order) {
            await PurchaseIntent.updateOne({ orderId: order._id, userId: req.user.id, status: "checkout_created" }, { $set: { status: "completed" } });
            const purchasedProduct = order.packageId ? await Package.findById(order.packageId).select("slug") : await Product.findById(order.productId).select("slug");
            const dashboardUserId = subscription.beneficiaryUserId || req.user.id;
            if (purchasedProduct) {
                await getOwnedProductOrder(dashboardUserId, purchasedProduct.slug);
                if (purchasedProduct.slug === "business-profile") {
                    if (subscription.beneficiaryUserId) {
                        await BusinessTeamMember.findOneAndUpdate({ ownerUserId: req.user.id, employeeUserId: subscription.beneficiaryUserId }, { $set: { status: "active" } });
                        await User.findByIdAndUpdate(subscription.beneficiaryUserId, { $set: { isActive: true } });
                    }
                    else await User.findByIdAndUpdate(req.user.id, { $set: { accountType: "business_owner" } });
                }
            }
        }

        return res.status(200).json({
            success: true,
            message: dashboardAccess
                ? "Subscription authorized successfully. Your card dashboard access is active."
                : "Payment authorization received. Your subscription is being confirmed.",
            data: { status: subscription.status, dashboardAccess }
        });
    } catch (error) {
        next(error);
    }
}

export async function createPurchaseCheckout(req, res, next) {
    
    let intent;
    let order;
    try {
        const { purchaseToken } = req.body || {};
        if (typeof purchaseToken !== "string" || purchaseToken.length < 32 || purchaseToken.length > 100) return res.status(400).json({ success: false, message: "Purchase session is invalid or expired." });
        const tokenHash = createHash("sha256").update(purchaseToken).digest("hex");
        intent = await PurchaseIntent.findOne({ tokenHash, userId: req.user.id, expiresAt: { $gt: new Date() }, status: { $in: ["pending", "checkout_created"] } });
        if (!intent) return res.status(404).json({ success: false, message: "Purchase session is invalid, expired, or unavailable." });

        const requestedItems = intent.items?.length ? intent.items : [{ productId: intent.productId, planId: intent.planId, quantity: 1, variant: "" }];
        const [resolvedItems, user] = await Promise.all([
            Promise.all(requestedItems.map(async (item) => {
                const [product, plan] = await Promise.all([
                    Product.findOne({ _id: item.productId, isActive: true }),
                    item.planId ? Plan.findOne({ _id: item.planId, productId: item.productId, isActive: true }) : null
                ]);
                return { product, plan, quantity: item.quantity || 1, variant: item.variant || "", unitPrice: plan?.setupPrice ?? product?.price };
            })),
            User.findById(req.user.id).select("name email")
        ]);
        if (!user || resolvedItems.some(({ product, plan, unitPrice }) => !product || (plan && plan.billingType !== "one_time") || !Number.isFinite(Number(unitPrice)) || Number(unitPrice) <= 0)) return res.status(400).json({ success: false, message: "This purchase is not configured as a one-time card checkout." });
        const subtotal = resolvedItems.reduce((sum, { unitPrice, quantity }) => sum + Number(unitPrice) * quantity, 0);
        if (!Number.isFinite(subtotal) || subtotal <= 0) return res.status(400).json({ success: false, message: "This card order does not have a valid price." });
        let discountAmount = 0;
        if (intent.couponId && intent.status === "pending") {
            if (intent.planId || intent.packageId || (intent.items || []).some((item) => item.planId)) return res.status(400).json({ success: false, message: "Coupons can only be used for one-time card purchases." });
            const coupon = await Coupon.findById(intent.couponId);
            const applied = await calculateCoupon(coupon, resolvedItems, req.user.id);
            discountAmount = applied.discountAmount;
            intent.discountAmount = discountAmount;
            await intent.save();
        } else if (intent.couponId) {
            discountAmount = Number(intent.discountAmount || 0);
        }
        let amount = Math.max(0, Math.round((subtotal - discountAmount) * 100) / 100);
        if (amount <= 0) return res.status(400).json({ success: false, message: "The card order total must be greater than zero." });
        const product = resolvedItems[0].product;
        const plan = resolvedItems[0].plan || null;
        const lineItems = resolvedItems.map(({ product, plan, quantity, variant, unitPrice }) => ({ productId: product._id, ...(plan ? { planId: plan._id } : {}), quantity, variant, unitPrice: Number(unitPrice), totalPrice: Number(unitPrice) * quantity }));
        const quantity = resolvedItems.reduce((sum, item) => sum + item.quantity, 0);
        const shippingAddress = await ShippingAddress.findOne({ userId: req.user.id }).sort({ isDefault: -1, updatedAt: -1 });

        if (intent.gatewayOrderId && intent.orderId) {
            order = await Order.findOne({ _id: intent.orderId, userId: req.user.id, productId: product._id });
            if (order && order.paymentStatus !== "paid") {
                amount = Number(order.totalAmount);
                if (intent.status === "pending") { intent.status = "checkout_created"; await intent.save(); }
                await Payment.findOneAndUpdate(
                    { orderId: order._id, gateway: "razorpay", gatewayOrderId: intent.gatewayOrderId },
                    { $set: { orderId: order._id, userId: req.user.id, gateway: "razorpay", gatewayOrderId: intent.gatewayOrderId, amount, currency: "INR", status: "pending" } },
                    { upsert: true, new: true, setDefaultsOnInsert: true }
                );
                return res.status(200).json({ success: true, data: { type: "order", keyId: configuration.razorpayKeyId, orderId: intent.gatewayOrderId, amount: Math.round(amount * 100), currency: "INR", productName: product.name, customer: { name: user.name, email: user.email } } });
            }
            if (order?.paymentStatus === "paid") return res.status(409).json({ success: false, message: "This card has already been purchased." });
        }
        if (intent.status !== "pending") return res.status(409).json({ success: false, message: "Checkout is already being prepared. Please retry in a moment." });
        intent = await PurchaseIntent.findOneAndUpdate({ _id: intent._id, status: "pending" }, { $set: { status: "checkout_creating" } }, { new: true });
        if (!intent) return res.status(409).json({ success: false, message: "Checkout is already being prepared. Please retry in a moment." });

        order = intent.orderId ? await Order.findOne({ _id: intent.orderId, userId: req.user.id, productId: product._id, paymentStatus: { $ne: "paid" } }) : null;
        if (!order) {
            order = await Order.create({
                orderNumber: `BLQ-${Date.now()}-${randomBytes(3).toString("hex").toUpperCase()}`,
                userId: req.user.id,
                productId: product._id,
                ...(plan ? { planId: plan._id } : {}),
                billingType: "one_time",
                quantity,
                lineItems,
                unitPrice: Number(resolvedItems[0].unitPrice),
                setupPrice: amount,
                discountAmount,
                ...(intent.couponId ? { couponId: intent.couponId, couponCode: intent.couponCode } : {}),
                totalAmount: amount,
                currency: "INR",
                dashboardAccess: false,
                ...(shippingAddress ? { shippingAddressId: shippingAddress._id, shippingSnapshot: createShippingSnapshot(shippingAddress) } : {})
            });
            intent.orderId = order._id;
            await intent.save();
        }
        const gatewayOrder = await razorpayRequest("/orders", {
            method: "POST",
            body: {
                amount: Math.round(amount * 100), currency: "INR", receipt: order.orderNumber,
                notes: { orderId: order._id.toString(), purchaseIntentId: intent._id.toString(), productSlug: product.slug }
            }
        });
        intent.gatewayOrderId = gatewayOrder.id;
        await intent.save();
        await Payment.findOneAndUpdate(
            { orderId: order._id, gateway: "razorpay", gatewayOrderId: gatewayOrder.id },
            { $set: { orderId: order._id, userId: req.user.id, gateway: "razorpay", gatewayOrderId: gatewayOrder.id, amount, currency: "INR", status: "pending", gatewayResponse: { orderId: gatewayOrder.id } } },
            { upsert: true, new: true, setDefaultsOnInsert: true }
        );
        intent.orderId = order._id;
        intent.gatewayOrderId = gatewayOrder.id;
        intent.status = "checkout_created";
        await intent.save();
        return res.status(201).json({ success: true, data: { type: "order", keyId: configuration.razorpayKeyId, orderId: gatewayOrder.id, amount: gatewayOrder.amount, currency: gatewayOrder.currency, productName: product.name, customer: { name: user.name, email: user.email } } });
    } catch (error) {
        if (intent?.status === "checkout_creating") await PurchaseIntent.updateOne({ _id: intent._id, status: "checkout_creating" }, { $set: { status: "pending" } }).catch(() => {});
        next(error);
    }
}

export async function verifyPurchaseCheckout(req, res, next) {
    try {
        const { purchaseToken, razorpay_order_id: gatewayOrderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body || {};
        if (typeof purchaseToken !== "string" || !gatewayOrderId || !paymentId || !signature) return res.status(400).json({ success: false, message: "Payment verification details are incomplete." });
        const tokenHash = createHash("sha256").update(purchaseToken).digest("hex");
        const intent = await PurchaseIntent.findOne({ tokenHash, userId: req.user.id, gatewayOrderId, orderId: { $ne: null }, status: { $in: ["checkout_created", "completed"] } });
        if (!intent) return res.status(404).json({ success: false, message: "Matching purchase session was not found." });
        const expected = createHmac("sha256", configuration.razorpayKeySecret).update(`${gatewayOrderId}|${paymentId}`).digest("hex");
        const receivedBuffer = Buffer.from(signature);
        const expectedBuffer = Buffer.from(expected);
        if (receivedBuffer.length !== expectedBuffer.length || !timingSafeEqual(receivedBuffer, expectedBuffer)) return res.status(400).json({ success: false, message: "Payment signature could not be verified." });

        const order = await Order.findOne({ _id: intent.orderId, userId: req.user.id, paymentStatus: { $ne: "paid" } });
        if (!order) {
            const paidOrder = await Order.findOne({ _id: intent.orderId, userId: req.user.id, paymentStatus: "paid" });
            if (paidOrder) {
                await recordCouponRedemption(paidOrder);
                return res.status(200).json({ success: true, message: "Payment is already verified.", data: { dashboardAccess: paidOrder.dashboardAccess } });
            }
            return res.status(404).json({ success: false, message: "Matching card order was not found." });
        }
        let gatewayPayment = await razorpayRequest(`/payments/${encodeURIComponent(paymentId)}`);
        const expectedAmount = Math.round(order.totalAmount * 100);
        if (gatewayPayment.order_id !== gatewayOrderId || Number(gatewayPayment.amount) !== expectedAmount || gatewayPayment.currency !== order.currency) return res.status(400).json({ success: false, message: "The payment does not match this card order." });
        if (gatewayPayment.status === "authorized") {
            debugger;
            await razorpayRequest(`/payments/${encodeURIComponent(paymentId)}/capture`, { method: "POST", body: { amount: expectedAmount, currency: order.currency } });
            gatewayPayment = await razorpayRequest(`/payments/${encodeURIComponent(paymentId)}`);
        }
        if (gatewayPayment.status !== "captured") return res.status(409).json({ success: false, message: "Payment has not been captured yet. You can retry verification shortly." });

        order.paymentStatus = "paid";
        order.orderStatus = "confirmed";
        const plan = order.planId ? await Plan.findById(order.planId).select("dashboardAccess") : null;
        order.dashboardAccess = Boolean(plan?.dashboardAccess);
        await order.save();
        await recordCouponRedemption(order);
        await Payment.findOneAndUpdate({ orderId: order._id, gateway: "razorpay", gatewayOrderId }, { $set: { transactionId: paymentId, amount: order.totalAmount, currency: order.currency, paymentMethod: gatewayPayment.method || "", status: "success", paidAt: new Date(), gatewayResponse: gatewayPayment } }, { upsert: true, new: true, setDefaultsOnInsert: true });
        intent.status = "completed";
        await intent.save();
        if (order.dashboardAccess) {
            const product = order.packageId ? await Package.findById(order.packageId).select("slug") : await Product.findById(order.productId).select("slug");
            if (product) await getOwnedProductOrder(req.user.id, product.slug);
        }
        return res.status(200).json({ success: true, message: "Payment verified successfully.", data: { dashboardAccess: order.dashboardAccess, orderId: order._id } });
    } catch (error) { next(error); }
}

export async function cancelProductSubscription(req, res, next) {
    try {
        const productSlug = req.params.productSlug;
        let beneficiary = null;
        if (req.body?.beneficiaryUserId) {
            beneficiary = await User.findOne({ _id: req.body.beneficiaryUserId, accountType: "business_employee", parentBusinessOwnerId: req.user.id }).select("_id");
            if (!beneficiary) return res.status(404).json({ success: false, message: "Employee account was not found under this business." });
        }
        const order = await getOwnedProductOrder(beneficiary?._id || req.user.id, productSlug);
        if (!order) {
            return res.status(404).json({ success: false, message: "No active card subscription was found." });
        }

        const subscription = await Subscription.findOne({
            userId: req.user.id,
            ...(beneficiary ? { beneficiaryUserId: beneficiary._id } : { beneficiaryUserId: null }),
            orderId: order._id,
            status: { $in: ["authenticated", "active", "past_due", "halted", "paused"] }
        }).sort({ createdAt: -1 });
        if (!subscription?.gatewaySubscriptionId) {
            return res.status(404).json({ success: false, message: "The active payment subscription could not be found." });
        }
        if (subscription.cancelAtPeriodEnd) {
            return res.status(200).json({
                success: true,
                message: "Your subscription is already set to cancel at the end of this billing period.",
                data: { cancelAtPeriodEnd: true, currentPeriodEnd: subscription.currentPeriodEnd }
            });
        }

        const gatewaySubscription = await razorpayRequest(
            `/subscriptions/${encodeURIComponent(subscription.gatewaySubscriptionId)}/cancel`,
            { method: "POST", body: { cancel_at_cycle_end: true } }
        );

        // Razorpay keeps the subscription active until the current cycle ends.
        // Its subscription.cancelled webhook will record the final cancellation.
        subscription.cancelAtPeriodEnd = true;
        if (gatewaySubscription.current_end) {
            subscription.currentPeriodEnd = new Date(gatewaySubscription.current_end * 1000);
            subscription.nextBillingDate = subscription.currentPeriodEnd;
        }
        await subscription.save();

        return res.status(200).json({
            success: true,
            message: "Cancellation scheduled. Your access remains available until the end of the current billing period.",
            data: { cancelAtPeriodEnd: true, currentPeriodEnd: subscription.currentPeriodEnd }
        });
    } catch (error) {
        next(error);
    }
}

export function cancelGoogleReviewSubscription(req, res, next) {
    req.params.productSlug = "google-review-card";
    return cancelProductSubscription(req, res, next);
}

export function cancelSocialMediaSubscription(req, res, next) {
    req.params.productSlug = "social-media-card";
    return cancelProductSubscription(req, res, next);
}

async function saveWebhookPayment({ order, userId, gatewaySubscriptionId = "", paymentEntity, status }) {
    if (!paymentEntity?.id || !order || !userId) return null;

    const gatewayOrderId = gatewaySubscriptionId || paymentEntity.order_id;
    const existing = await Payment.findOne({ gateway: "razorpay", transactionId: paymentEntity.id });
    const pending = !existing && gatewayOrderId
        ? await Payment.findOne({
            gateway: "razorpay",
            gatewayOrderId,
            transactionId: "",
            status: { $in: ["created", "pending"] }
        })
        : null;
    const filter = existing
        ? { _id: existing._id }
        : pending
            ? { _id: pending._id }
            : { gateway: "razorpay", transactionId: paymentEntity.id };
    const amount = Number(paymentEntity.amount);

    return Payment.findOneAndUpdate(
        filter,
        {
            $set: {
                orderId: order._id,
                userId,
                gateway: "razorpay",
                gatewayOrderId,
                transactionId: paymentEntity.id,
                amount: Number.isFinite(amount) ? amount / 100 : 0,
                currency: paymentEntity.currency || order.currency || "INR",
                paymentMethod: paymentEntity.method || "",
                status,
                paidAt: status === "success"
                    ? (paymentEntity.created_at ? new Date(paymentEntity.created_at * 1000) : new Date())
                    : null,
                gatewayResponse: paymentEntity
            }
        },
        { upsert: !existing && !pending, new: true, setDefaultsOnInsert: true }
    );
}

export async function handleRazorpayWebhook(req, res, next) {
    try {
        debugger;
        const webhookSecret = configuration.razorpayWebhookSecret;
        const signature = req.headers["x-razorpay-signature"];
        if (!webhookSecret) {
            return res.status(503).json({ success: false, message: "Razorpay webhook secret is not configured." });
        }
        if (typeof signature !== "string" || !req.rawBody) {
            return res.status(400).json({ success: false, message: "Webhook signature is missing." });
        }

        const expected = createHmac("sha256", webhookSecret).update(req.rawBody).digest("hex");
        const signatureBuffer = Buffer.from(signature);
        const expectedBuffer = Buffer.from(expected);
        if (signatureBuffer.length !== expectedBuffer.length || !timingSafeEqual(signatureBuffer, expectedBuffer)) {
            return res.status(400).json({ success: false, message: "Webhook signature could not be verified." });
        }

        const event = req.body?.event;
        const paymentEntity = req.body?.payload?.payment?.entity;
        const subscriptionEntity = req.body?.payload?.subscription?.entity;
        const subscriptionId = subscriptionEntity?.id || paymentEntity?.subscription_id;
        const isSubscriptionEvent = event?.startsWith("subscription.") || Boolean(subscriptionId);

        if (["payment.captured", "payment.failed"].includes(event) && !isSubscriptionEvent && paymentEntity?.order_id) {
            const paymentRecord = await Payment.findOne({ gateway: "razorpay", gatewayOrderId: paymentEntity.order_id });
            if (!paymentRecord) {
                return res.status(200).json({ success: true, message: "Payment order is not managed by this application." });
            }
            const order = await Order.findById(paymentRecord.orderId);
            if (!order || order.billingType !== "one_time") {
                return res.status(200).json({ success: true, message: "Payment event is not a one time card order." });
            }

            if (event === "payment.captured") {
                if (Number(paymentEntity.amount) !== Math.round(order.totalAmount * 100) || paymentEntity.currency !== order.currency) {
                    return res.status(400).json({ success: false, message: "Captured payment does not match the card order." });
                }
                if (order.paymentStatus !== "paid") {
                    order.paymentStatus = "paid";
                    order.orderStatus = "confirmed";
                    const plan = order.planId ? await Plan.findById(order.planId).select("dashboardAccess") : null;
                    order.dashboardAccess = Boolean(plan?.dashboardAccess);
                    await order.save();
                }
                await recordCouponRedemption(order);
                await saveWebhookPayment({ order, userId: order.userId, paymentEntity, status: "success" });
                await PurchaseIntent.updateOne({ orderId: order._id, status: "checkout_created" }, { $set: { status: "completed" } });
                if (order.dashboardAccess) {
                    const product = order.packageId
                        ? await Package.findById(order.packageId).select("slug")
                        : await Product.findById(order.productId).select("slug");
                    if (product) await getOwnedProductOrder(order.userId, product.slug);
                }
                return res.status(200).json({ success: true, message: "Captured card payment processed." });
            }

            await saveWebhookPayment({ order, userId: order.userId, paymentEntity, status: "failed" });
            if (order.paymentStatus !== "paid") {
                order.paymentStatus = "failed";
                await order.save();
            }
            return res.status(200).json({ success: true, message: "Failed card payment recorded." });
        }

        if (!isSubscriptionEvent || !subscriptionId) {
            return res.status(200).json({ success: true, message: "Webhook event is not managed by this application." });
        }

        const statusByEvent = {
            "subscription.authenticated": "authenticated",
            "subscription.activated": "active",
            "subscription.charged": "active",
            "subscription.pending": "past_due",
            "subscription.halted": "halted",
            "subscription.paused": "paused",
            "subscription.resumed": "active",
            "subscription.cancelled": "cancelled",
            "subscription.completed": "expired",
            "payment.captured": "active",
            "payment.failed": "past_due"
        };
        const nextStatus = statusByEvent[event];
        if (!nextStatus) {
            return res.status(200).json({ success: true, message: "Webhook event ignored." });
        }

        const subscription = await Subscription.findOne({ gatewaySubscriptionId: subscriptionId });
        if (!subscription) {
            return res.status(200).json({ success: true, message: "Subscription is not managed by this application." });
        }

        const order = await Order.findById(subscription.orderId);
        if (!order) {
            return res.status(200).json({ success: true, message: "Subscription order was not found." });
        }

        const eventTimestamp = Number(req.body?.created_at);
        const eventAt = Number.isFinite(eventTimestamp) && eventTimestamp > 0
            ? new Date(eventTimestamp * 1000)
            : new Date();
        const applyLifecycleUpdate = !subscription.lastWebhookAt || eventAt >= subscription.lastWebhookAt;

        if (applyLifecycleUpdate) {
            subscription.status = nextStatus;
            subscription.lastWebhookAt = eventAt;
            subscription.lastWebhookEvent = event;
            if (subscriptionEntity?.start_at) subscription.startDate = new Date(subscriptionEntity.start_at * 1000);
            if (subscriptionEntity?.current_start) subscription.currentPeriodStart = new Date(subscriptionEntity.current_start * 1000);
            if (subscriptionEntity?.current_end) {
                subscription.currentPeriodEnd = new Date(subscriptionEntity.current_end * 1000);
                subscription.nextBillingDate = subscription.currentPeriodEnd;
            }
            if (event === "subscription.cancelled") {
                subscription.cancelledAt = subscriptionEntity?.ended_at
                    ? new Date(subscriptionEntity.ended_at * 1000)
                    : eventAt;
                subscription.cancelAtPeriodEnd = false;
            } else if (event === "subscription.completed") {
                subscription.endedAt = subscriptionEntity?.ended_at
                    ? new Date(subscriptionEntity.ended_at * 1000)
                    : eventAt;
                subscription.cancelAtPeriodEnd = false;
            } else if (event === "subscription.resumed") {
                subscription.cancelAtPeriodEnd = false;
                subscription.cancelledAt = null;
                subscription.endedAt = null;
            }
            await subscription.save();
        }

        const isSuccessfulCharge = ["payment.captured", "subscription.charged"].includes(event);
        const isFailedCharge = ["payment.failed", "subscription.pending", "subscription.halted"].includes(event);
        if (paymentEntity && (isSuccessfulCharge || isFailedCharge || event === "subscription.authenticated")) {
            debugger;
            await saveWebhookPayment({
                order,
                userId: subscription.userId,
                gatewaySubscriptionId: subscriptionId,
                paymentEntity,
                status: isSuccessfulCharge || event === "subscription.authenticated" ? "success" : "failed"
            });
        }

        if (applyLifecycleUpdate) {
            if (["active", "authenticated"].includes(subscription.status)) {
                order.dashboardAccess = true;
                if (order.orderStatus === "pending") order.orderStatus = "confirmed";
            } else {
                order.dashboardAccess = Boolean(await Subscription.exists({
                    orderId: order._id,
                    _id: { $ne: subscription._id },
                    status: { $in: ["authenticated", "active"] }
                }));
            }
            if (isSuccessfulCharge || ["subscription.activated"].includes(event)) order.paymentStatus = "paid";
            if (isFailedCharge) order.paymentStatus = "failed";
            await order.save();
        }

        if (applyLifecycleUpdate && ["active", "authenticated"].includes(subscription.status)) {
            await PurchaseIntent.updateOne({ orderId: order._id, status: "checkout_created" }, { $set: { status: "completed" } });
            const product = order.packageId
                ? await Package.findById(order.packageId).select("slug")
                : await Product.findById(order.productId).select("slug");
            const dashboardUserId = subscription.beneficiaryUserId || subscription.userId;
            if (product) await getOwnedProductOrder(dashboardUserId, product.slug);
        }

        return res.status(200).json({ success: true, message: "Subscription webhook processed." });
    } catch (error) {
        next(error);
    }
}
