import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import mongoose from "mongoose";
import { configuration } from "../config/configuration.js";
import Order from "../models/order.model.js";
import Payment from "../models/payment.model.js";
import Plan from "../models/plan.model.js";
import Product from "../models/product.model.js";
import Subscription from "../models/subscription.model.js";
import User from "../models/user.model.js";
import { getOwnedProductOrder } from "./googleReviewDashboard.controller.js";
import ReviewCard from "../models/reviewCard.model.js";
import BusinessTeamMember from "../models/businessTeamMember.model.js";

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
    try {
        const { planId, beneficiaryUserId } = req.body || {};
        if (!mongoose.isValidObjectId(planId)) {
            return res.status(400).json({ success: false, message: "Choose a valid subscription plan." });
        }
        const plan = await Plan.findOne({ _id: planId, isActive: true });
        if (!plan || plan.billingType !== "recurring") {
            return res.status(404).json({ success: false, message: "Subscription plan was not found." });
        }
        const product = await Product.findOne({ _id: plan.productId, isActive: true });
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

        const existingOrders = await Order.find({ userId: account._id, productId: product._id }).sort({ createdAt: -1 });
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
                productId: product._id,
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
            const purchasedProduct = await Product.findById(order.productId).select("slug");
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
            status: { $in: ["authenticated", "active"] }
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

export async function handleRazorpayWebhook(req, res, next) {
    try {
        const webhookSecret = configuration.razorpayWebhookSecret;
        const signature = req.headers["x-razorpay-signature"];
        if (!webhookSecret) return res.status(503).json({ success: false, message: "Razorpay webhook secret is not configured." });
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
        const entity = req.body?.payload?.subscription?.entity;
        const gatewaySubscriptionId = entity?.id || req.body?.payload?.payment?.entity?.subscription_id;
        if (!gatewaySubscriptionId) return res.status(200).json({ success: true, message: "Webhook received." });

        const statusByEvent = {
            "subscription.authenticated": "authenticated",
            "subscription.activated": "active",
            "subscription.charged": "active",
            "subscription.halted": "past_due",
            "subscription.paused": "paused",
            "subscription.resumed": "active",
            "subscription.cancelled": "cancelled",
            "subscription.completed": "expired"
        };
        const nextStatus = statusByEvent[event];
        if (!nextStatus) return res.status(200).json({ success: true, message: "Webhook event ignored." });

        const subscription = await Subscription.findOne({ gatewaySubscriptionId });
        if (!subscription) return res.status(200).json({ success: true, message: "Subscription is not managed by this application." });
        subscription.status = nextStatus;
        if (entity?.current_start) subscription.currentPeriodStart = new Date(entity.current_start * 1000);
        if (entity?.current_end) {
            subscription.currentPeriodEnd = new Date(entity.current_end * 1000);
            subscription.nextBillingDate = subscription.currentPeriodEnd;
        }
        if (event === "subscription.cancelled") {
            subscription.cancelledAt = entity?.ended_at ? new Date(entity.ended_at * 1000) : new Date();
            subscription.cancelAtPeriodEnd = false;
        }
        await subscription.save();

        const order = await Order.findById(subscription.orderId);
        if (order) {
            if (["active", "authenticated"].includes(nextStatus)) {
                order.dashboardAccess = true;
                if (order.orderStatus === "pending") order.orderStatus = "confirmed";
            } else {
                order.dashboardAccess = Boolean(await Subscription.exists({
                    orderId: order._id,
                    _id: { $ne: subscription._id },
                    status: { $in: ["authenticated", "active"] }
                }));
                // Subscription cancellation only disables digital access; it does not undo the physical card order.
            }
            if (event === "subscription.charged") order.paymentStatus = "paid";
            if (event === "subscription.halted") order.paymentStatus = "failed";
            await order.save();
        }
        if (["active", "authenticated"].includes(nextStatus) && order) {
            const purchasedProduct = await Product.findById(order.productId).select("slug");
            if (purchasedProduct) await getOwnedProductOrder(subscription.userId, purchasedProduct.slug);
        }

        const charge = req.body?.payload?.payment?.entity;
        if (event === "subscription.charged" && charge?.id && order) {
            await Payment.findOneAndUpdate(
                { transactionId: charge.id },
                {
                    orderId: order._id,
                    userId: subscription.userId,
                    gateway: "razorpay",
                    gatewayOrderId: gatewaySubscriptionId,
                    transactionId: charge.id,
                    amount: Number(charge.amount || 0) / 100,
                    currency: charge.currency || "INR",
                    paymentMethod: charge.method || "",
                    status: "success",
                    paidAt: charge.created_at ? new Date(charge.created_at * 1000) : new Date(),
                    gatewayResponse: charge
                },
                { upsert: true, new: true, setDefaultsOnInsert: true }
            );
        }
        return res.status(200).json({ success: true, message: "Webhook processed." });
    } catch (error) {
        next(error);
    }
}
