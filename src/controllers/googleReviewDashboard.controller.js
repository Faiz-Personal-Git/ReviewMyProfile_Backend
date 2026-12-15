import { randomBytes } from "node:crypto";
import Business from "../models/business.model.js";
import Order from "../models/order.model.js";
import Package from "../models/package.model.js";
import Product from "../models/product.model.js";
import ReviewCard from "../models/reviewCard.model.js";
import Subscription from "../models/subscription.model.js";
import Shipment from "../models/shipment.model.js";
import SafetyTag from "../models/safetyTag.model.js";
import DigitalProfile from "../models/digitalProfile.model.js";
import User from "../models/user.model.js";
import { configuration } from "../config/configuration.js";
import QRCode from "qrcode";
import { createShippingSnapshot, getShippingAddressForOrder } from "../services/shippingAddress.service.js";

export async function getOwnedProductOrder(userId, productSlug) {
    const packageRecord = await Package.findOne({ slug: productSlug }).select("_id");
    const legacyProduct = packageRecord ? null : await Product.findOne({ slug: productSlug }).select("_id");
    if (!packageRecord && !legacyProduct) return null;
    const ownerFilter = packageRecord ? { $or: [{ packageId: packageRecord._id }, { productId: packageRecord._id }] } : { productId: legacyProduct._id };
    const orders = await Order.find({ userId, ...ownerFilter }).sort({ createdAt: -1 });
    if (!orders.length) return null;
    const orderIds = orders.map((order) => order._id);
    const [activeSubscriptions, cards, safetyTags, digitalProfiles] = await Promise.all([
        Subscription.find({ $or: [{ userId }, { beneficiaryUserId: userId }], orderId: { $in: orderIds }, status: { $in: ["authenticated", "active"] } }).sort({ createdAt: -1 }),
        ReviewCard.find({ userId, orderId: { $in: orderIds } }).select("orderId").sort({ createdAt: -1 }),
        SafetyTag.find({ userId, productSlug, orderId: { $in: orderIds } }).select("orderId").sort({ createdAt: -1 }),
        DigitalProfile.find({ userId, productSlug, orderId: { $in: orderIds } }).select("orderId").sort({ createdAt: -1 })
    ]);
    const activeSubscription = activeSubscriptions[0];
    if (!activeSubscription) {
        return orders.find((order) => order.billingType === "one_time" && order.paymentStatus === "paid" && order.dashboardAccess) || null;
    }
    const accessEndsAt = activeSubscription.currentPeriodEnd || activeSubscription.nextBillingDate;
    if (activeSubscription.cancelAtPeriodEnd && accessEndsAt && accessEndsAt <= new Date()) return null;
    const activeOrder = orders.find((item) => item._id.equals(activeSubscription.orderId));
    if (!activeOrder) return null;

    // Older checkout versions created a fresh, empty order for every renewal.
    // Reattach the active subscription to the existing product order so profile
    // setup, public QR identity, scans, and insights remain intact.
    const cardOrderIds = new Set(cards.map((card) => card.orderId.toString()));
    const safetyTagOrderIds = new Set(safetyTags.map((tag) => tag.orderId.toString()));
    const digitalProfileOrderIds = new Set(digitalProfiles.map((profile) => profile.orderId.toString()));
    const canonicalOrder = orders.find((item) => item.businessId && cardOrderIds.has(item._id.toString()))
        || orders.find((item) => cardOrderIds.has(item._id.toString()))
        || orders.find((item) => safetyTagOrderIds.has(item._id.toString()))
        || orders.find((item) => digitalProfileOrderIds.has(item._id.toString()));
    if (!canonicalOrder) {
        if (!activeOrder.dashboardAccess) {
            activeOrder.dashboardAccess = true;
            await activeOrder.save();
        }
        return activeOrder;
    }

    if (!canonicalOrder._id.equals(activeOrder._id)) {
        activeSubscription.orderId = canonicalOrder._id;
        await activeSubscription.save();
        activeOrder.renewalOfOrderId = canonicalOrder._id;
        await activeOrder.save();
        const anotherActiveSubscription = await Subscription.exists({
            userId,
            orderId: activeOrder._id,
            _id: { $ne: activeSubscription._id },
            status: { $in: ["authenticated", "active"] }
        });
        if (!anotherActiveSubscription) {
            activeOrder.dashboardAccess = false;
            await activeOrder.save();
        }
    }
    if (!canonicalOrder.dashboardAccess) {
        canonicalOrder.dashboardAccess = true;
        await canonicalOrder.save();
    }
    return canonicalOrder;
}

export function getOwnedGoogleReviewOrder(userId) {
    return getOwnedProductOrder(userId, "google-review-card");
}

const reviewSlugPattern = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
const reservedReviewSlugs = new Set(["signin", "signup", "dashboard", "review", "profile", "admin", "api", "products", "payment", "google-review"]);

async function suggestReviewSlug(value, currentCardId) {
    const base = String(value || "business").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 44) || "business";
    let candidate = base;
    let suffix = 2;
    const excluded = currentCardId ? { _id: { $ne: currentCardId } } : {};
    while (await ReviewCard.exists({ cardType: "google_review", ...excluded, slug: candidate })) {
        candidate = `${base.slice(0, 46 - String(suffix).length)}-${suffix++}`;
    }
    return candidate;
}

export async function checkGoogleReviewSlugAvailability(req, res, next) {
    try {
        const order = await getOwnedGoogleReviewOrder(req.user.id);
        if (!order) return res.status(403).json({ success: false, message: "An active Google Review Card subscription is required." });
        const card = await ReviewCard.findOne({ orderId: order._id, userId: req.user.id, cardType: "google_review" }).select("_id slug");
        const slug = String(req.query.slug || "").trim().toLowerCase();
        if (slug.length < 3 || slug.length > 50 || !reviewSlugPattern.test(slug)) return res.status(200).json({ success: true, data: { available: false, reason: "format" } });
        if (reservedReviewSlugs.has(slug)) return res.status(200).json({ success: true, data: { available: false, reason: "reserved" } });
        const belongsToCard = card?.slug === slug;
        const conflictQuery = { cardType: "google_review", slug };
        if (card) conflictQuery._id = { $ne: card._id };
        const conflict = belongsToCard ? false : await ReviewCard.exists(conflictQuery);
        return res.status(200).json({ success: true, data: { available: !conflict, reason: conflict ? "taken" : "available", suggestion: conflict ? await suggestReviewSlug(slug, card?._id) : "" } });
    } catch (error) {
        next(error);
    }
}

function isValidWebUrl(value) {
    try {
        const url = new URL(value);
        return url.protocol === "https:" || url.protocol === "http:";
    } catch {
        return false;
    }
}

export async function getGoogleReviewDashboard(req, res, next) {
    try {
        const order = await getOwnedGoogleReviewOrder(req.user.id);
        if (!order) return res.status(403).json({ success: false, message: "An active Google Review Card subscription is required." });

        const [business, card, subscription, shipment, user] = await Promise.all([
            order.businessId ? Business.findOne({ _id: order.businessId, userId: req.user.id }) : null,
            ReviewCard.findOne({ orderId: order._id, userId: req.user.id }),
            Subscription.findOne({ orderId: order._id, userId: req.user.id }).sort({ createdAt: -1 }),
            Shipment.findOne({ orderId: order._id, userId: req.user.id }).select("courierName trackingNumber trackingUrl shipmentStatus shippedAt deliveredAt"),
            User.findById(req.user.id).select("name email")
        ]);
        const shippingAddress = await getShippingAddressForOrder(req.user.id, order);
        const cardData = card ? card.toObject() : null;
        if (cardData?.qrCodeUrl) {
            cardData.qrCodeImage = await QRCode.toDataURL(cardData.qrCodeUrl, { errorCorrectionLevel: "M", margin: 2, width: 220 });
        }
        return res.status(200).json({
            success: true,
            data: {
                order: {
                    id: order._id,
                    orderNumber: order.orderNumber,
                    orderStatus: order.orderStatus,
                    paymentStatus: order.paymentStatus,
                    shippingStatus: order.shippingStatus,
                    shippingSnapshot: order.toObject({ getters: true }).shippingSnapshot,
                    shipment,
                    placedAt: order.shippingStatus !== "pending" ? order.updatedAt : null
                },
                user,
                business,
                hasShippingAddress: Boolean(shippingAddress),
                card: cardData,
                subscription: subscription ? {
                    status: subscription.status,
                    currentPeriodEnd: subscription.currentPeriodEnd,
                    nextBillingDate: subscription.nextBillingDate
                } : null
            }
        });
    } catch (error) {
        next(error);
    }
}

export async function saveGoogleReviewSetup(req, res, next) {
    try {
        const order = await getOwnedGoogleReviewOrder(req.user.id);
        if (!order) return res.status(403).json({ success: false, message: "An active Google Review Card subscription is required." });

        const { business: businessInput = {}, cardDesign = "classic", themeColor = "#16834a" } = req.body || {};
        const slug = typeof req.body?.slug === "string" ? req.body.slug.trim().toLowerCase() : "";
        if (slug.length < 3 || slug.length > 50 || !reviewSlugPattern.test(slug)) return res.status(400).json({ success: false, message: "Profile URL slug is required. Use 3–50 lowercase letters, numbers, dots, or hyphens." });
        if (reservedReviewSlugs.has(slug)) return res.status(400).json({ success: false, message: "That profile URL is reserved. Choose another slug." });
        if (!["classic", "review-gradient", "midnight"].includes(cardDesign)) return res.status(400).json({ success: false, message: "Choose an available Google Review template." });
        const allowedThemeColors = ["#16834a", "#ffffff", "#252b29", "#a3423b", "#32765a", "#425f93", "#b18b4c"];
        if (!allowedThemeColors.includes(String(themeColor).toLowerCase())) return res.status(400).json({ success: false, message: "Choose an available template color." });
        const businessName = typeof businessInput.businessName === "string" ? businessInput.businessName.trim() : "";
        const reviewUrl = typeof businessInput.googleReviewUrl === "string" ? businessInput.googleReviewUrl.trim() : "";
        if (!businessName) return res.status(400).json({ success: false, message: "Business name is required." });
        if (!reviewUrl || !isValidWebUrl(reviewUrl)) return res.status(400).json({ success: false, message: "Enter a valid Google review link beginning with http:// or https://." });

        const businessData = {
            businessName,
            businessCategory: String(businessInput.businessCategory || "").trim(),
            businessEmail: String(businessInput.businessEmail || "").trim().toLowerCase(),
            businessPhone: String(businessInput.businessPhone || "").replace(/\D/g, ""),
            businessPhoneCountryCode: `+${String(businessInput.businessPhoneCountryCode || "+91").replace(/\D/g, "")}`,
            website: String(businessInput.website || "").trim(),
            logo: String(businessInput.logo || "").trim(),
            googleReviewUrl: reviewUrl,
            googlePlaceId: String(businessInput.googlePlaceId || "").trim(),
            address: {
                addressLine1: String(businessInput.address?.addressLine1 || "").trim(),
                addressLine2: String(businessInput.address?.addressLine2 || "").trim(),
                city: String(businessInput.address?.city || "").trim(),
                state: String(businessInput.address?.state || "").trim(),
                country: String(businessInput.address?.country || "India").trim(),
                postalCode: String(businessInput.address?.postalCode || "").trim()
            }
        };
        if (businessData.businessPhone && !/^\d{4,15}$/.test(businessData.businessPhone)) return res.status(400).json({ success: false, message: "Business phone must contain digits only (4–15 digits)." });
        if (!/^\+\d{1,4}$/.test(businessData.businessPhoneCountryCode)) return res.status(400).json({ success: false, message: "Choose a valid business phone country code." });
        let business;
        if (order.businessId) {
            business = await Business.findOneAndUpdate(
                { _id: order.businessId, userId: req.user.id, status: { $ne: "deleted" } },
                { $set: businessData },
                { new: true, runValidators: true }
            );
        } else {
            business = await Business.create({ ...businessData, userId: req.user.id });
            order.businessId = business._id;
        }
        if (!business) return res.status(404).json({ success: false, message: "Business profile was not found." });
        order.businessId = business._id;
        await order.save();

        order.dashboardAccess = true;
        await order.save();

        let card = await ReviewCard.findOne({ orderId: order._id, userId: req.user.id, cardType: "google_review" });
        if (!card) {
            const publicCode = randomBytes(8).toString("hex");
            card = new ReviewCard({ orderId: order._id, userId: req.user.id, businessId: business._id, planId: order.planId, cardNumber: `GRC-${randomBytes(5).toString("hex").toUpperCase()}`, publicCode, cardName: "Google Review Card", cardType: "google_review", status: "pending" });
        }
        const conflict = await ReviewCard.exists({ cardType: "google_review", _id: { $ne: card._id }, slug });
        if (conflict) return res.status(409).json({ success: false, message: `That profile URL is already in use. Try ${await suggestReviewSlug(slug, card._id)}.` });
        card.slug = slug;
        card.businessId = business._id;
        card.planId = order.planId;
        card.cardDesign = cardDesign;
        card.themeColor = String(themeColor).toLowerCase();
        card.destinationUrl = reviewUrl;
        const clientUrl = (configuration.clientUrl || "http://localhost:5173").split(",")[0].replace(/\/$/, "");
        card.qrCodeUrl = `${clientUrl}/review/${encodeURIComponent(slug)}?source=qr`;
        await card.save();
        await ReviewCard.updateOne({ _id: card._id }, { $unset: { previousSlugs: 1 } });

        return res.status(200).json({ success: true, message: "Business and card details saved.", data: { business, card } });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ success: false, message: "That profile URL was just claimed. Choose another slug and try again." });
        next(error);
    }
}

export async function placeGoogleReviewOrder(req, res, next) {
    try {
        const order = await getOwnedGoogleReviewOrder(req.user.id);
        if (!order) return res.status(403).json({ success: false, message: "An active Google Review Card subscription is required." });
        if (order.shippingStatus !== "pending" || ["processing", "completed"].includes(order.orderStatus)) {
            return res.status(200).json({ success: true, message: "This card order has already been placed.", data: { orderStatus: order.orderStatus, shippingStatus: order.shippingStatus, orderNumber: order.orderNumber } });
        }

        const [business, card] = await Promise.all([
            order.businessId ? Business.findOne({ _id: order.businessId, userId: req.user.id }) : null,
            ReviewCard.findOne({ orderId: order._id, userId: req.user.id })
        ]);
        const shippingAddress = await getShippingAddressForOrder(req.user.id, order);
        if (!business || !shippingAddress || !card || !business.googleReviewUrl) {
            return res.status(400).json({ success: false, message: "Save your business and card details, then add a shipping address in the Master Dashboard." });
        }

        const placedOrder = await Order.findOneAndUpdate(
            { _id: order._id, userId: req.user.id, shippingStatus: "pending", orderStatus: { $in: ["pending", "confirmed"] } },
            {
                $set: {
                    orderStatus: "processing",
                    shippingStatus: "processing",
                    shippingAddressId: shippingAddress._id,
                    shippingSnapshot: createShippingSnapshot(shippingAddress)
                }
            },
            { new: true }
        );
        if (!placedOrder) {
            const latestOrder = await Order.findOne({ _id: order._id, userId: req.user.id });
            if (latestOrder && (latestOrder.shippingStatus !== "pending" || ["processing", "completed"].includes(latestOrder.orderStatus))) {
                return res.status(200).json({ success: true, message: "This card order has already been placed.", data: { orderStatus: latestOrder.orderStatus, shippingStatus: latestOrder.shippingStatus, orderNumber: latestOrder.orderNumber } });
            }
            return res.status(409).json({ success: false, message: "Your order could not be placed. Please save your setup and try again." });
        }

        return res.status(200).json({
            success: true,
            message: "Your Google Review Card order has been placed.",
            data: { orderStatus: placedOrder.orderStatus, shippingStatus: placedOrder.shippingStatus, orderNumber: placedOrder.orderNumber }
        });
    } catch (error) {
        next(error);
    }
}
