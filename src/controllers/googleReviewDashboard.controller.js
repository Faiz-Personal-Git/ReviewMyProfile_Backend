import { randomBytes } from "node:crypto";
import Business from "../models/business.model.js";
import Order from "../models/order.model.js";
import Product from "../models/product.model.js";
import ReviewCard from "../models/reviewCard.model.js";
import ShippingAddress from "../models/shippingAddress.model.js";
import Subscription from "../models/subscription.model.js";
import Shipment from "../models/shipment.model.js";
import SafetyTag from "../models/safetyTag.model.js";
import DigitalProfile from "../models/digitalProfile.model.js";
import { configuration } from "../config/configuration.js";
import QRCode from "qrcode";

export async function getOwnedProductOrder(userId, productSlug) {
    const product = await Product.findOne({ slug: productSlug }).select("_id");
    if (!product) return null;
    const orders = await Order.find({ userId, productId: product._id }).sort({ createdAt: -1 });
    if (!orders.length) return null;
    const orderIds = orders.map((order) => order._id);
    const [activeSubscriptions, cards, safetyTags, digitalProfiles] = await Promise.all([
        Subscription.find({ $or: [{ userId }, { beneficiaryUserId: userId }], orderId: { $in: orderIds }, status: { $in: ["authenticated", "active"] } }).sort({ createdAt: -1 }),
        ReviewCard.find({ userId, orderId: { $in: orderIds } }).select("orderId").sort({ createdAt: -1 }),
        SafetyTag.find({ userId, productSlug, orderId: { $in: orderIds } }).select("orderId").sort({ createdAt: -1 }),
        DigitalProfile.find({ userId, productSlug, orderId: { $in: orderIds } }).select("orderId").sort({ createdAt: -1 })
    ]);
    const activeSubscription = activeSubscriptions[0];
    if (!activeSubscription) return null;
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

        const [business, shippingAddress, card, subscription, shipment] = await Promise.all([
            order.businessId ? Business.findOne({ _id: order.businessId, userId: req.user.id }) : null,
            order.shippingAddressId ? ShippingAddress.findOne({ _id: order.shippingAddressId, userId: req.user.id }) : null,
            ReviewCard.findOne({ orderId: order._id, userId: req.user.id }),
            Subscription.findOne({ orderId: order._id, userId: req.user.id }).sort({ createdAt: -1 }),
            Shipment.findOne({ orderId: order._id, userId: req.user.id }).select("courierName trackingNumber trackingUrl shipmentStatus shippedAt deliveredAt")
        ]);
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
                    shippingSnapshot: order.shippingSnapshot,
                    shipment,
                    placedAt: order.shippingStatus !== "pending" ? order.updatedAt : null
                },
                business,
                shippingAddress,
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

        const { business: businessInput = {}, shipping: shippingInput = {}, cardDesign = "classic", section = "" } = req.body || {};
        const businessName = typeof businessInput.businessName === "string" ? businessInput.businessName.trim() : "";
        const reviewUrl = typeof businessInput.googleReviewUrl === "string" ? businessInput.googleReviewUrl.trim() : "";
        if (!businessName) return res.status(400).json({ success: false, message: "Business name is required." });
        if (!reviewUrl || !isValidWebUrl(reviewUrl)) return res.status(400).json({ success: false, message: "Enter a valid Google review link beginning with http:// or https://." });

        const shippingFields = ["fullName", "phone", "alternatePhone", "addressLine1", "addressLine2", "city", "state", "country", "postalCode"];
        const shippingData = Object.fromEntries(shippingFields.map((field) => [field, String(shippingInput[field] || "").trim()]));
        const requiredShipping = ["fullName", "phone", "addressLine1", "city", "state", "postalCode"];
        const hasShippingInput = shippingFields.filter((field) => field !== "country").some((field) => shippingData[field]);
        const missingShipping = requiredShipping.some((field) => !shippingData[field]);
        if (hasShippingInput && missingShipping) return res.status(400).json({ success: false, message: "Complete the required shipping details before saving." });
        if (section === "shipping" && missingShipping) return res.status(400).json({ success: false, message: "Complete the required shipping details before saving." });
        if (section === "shipping" && order.shippingStatus !== "pending") return res.status(409).json({ success: false, message: "Shipping details are locked after you place the order. Contact support if they need to change." });

        const businessData = {
            businessName,
            businessCategory: String(businessInput.businessCategory || "").trim(),
            businessEmail: String(businessInput.businessEmail || "").trim().toLowerCase(),
            businessPhone: String(businessInput.businessPhone || "").trim(),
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

        let shippingAddress = null;
        if (hasShippingInput && order.shippingStatus === "pending") {
            if (order.shippingAddressId) {
                shippingAddress = await ShippingAddress.findOneAndUpdate(
                    { _id: order.shippingAddressId, userId: req.user.id },
                    { $set: shippingData },
                    { new: true, runValidators: true }
                );
            } else {
                shippingAddress = await ShippingAddress.create({ ...shippingData, userId: req.user.id, isDefault: true });
                order.shippingAddressId = shippingAddress._id;
            }
        } else if (order.shippingAddressId) {
            shippingAddress = await ShippingAddress.findOne({ _id: order.shippingAddressId, userId: req.user.id });
        }
        if (order.shippingAddressId && !shippingAddress) return res.status(404).json({ success: false, message: "Shipping address was not found." });

        order.dashboardAccess = true;
        await order.save();

        const publicCode = randomBytes(8).toString("hex");
        const publicUrl = `${(configuration.clientUrl || "http://localhost:5173").split(",")[0].replace(/\/$/, "")}/review/${publicCode}?source=qr`;
        const card = await ReviewCard.findOneAndUpdate(
            { orderId: order._id, userId: req.user.id },
            {
                $set: { businessId: business._id, planId: order.planId, cardDesign, destinationUrl: reviewUrl },
                $setOnInsert: {
                    orderId: order._id,
                    userId: req.user.id,
                    cardNumber: `GRC-${randomBytes(5).toString("hex").toUpperCase()}`,
                    publicCode,
                    cardName: "Google Review Card",
                    cardType: "google_review",
                    status: "pending",
                    qrCodeUrl: publicUrl
                }
            },
            { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
        );

        return res.status(200).json({ success: true, message: hasShippingInput ? "Business, card, and shipping details saved." : "Business and card details saved.", data: { business, shippingAddress, card } });
    } catch (error) {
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

        const [business, shippingAddress, card] = await Promise.all([
            order.businessId ? Business.findOne({ _id: order.businessId, userId: req.user.id }) : null,
            order.shippingAddressId ? ShippingAddress.findOne({ _id: order.shippingAddressId, userId: req.user.id }) : null,
            ReviewCard.findOne({ orderId: order._id, userId: req.user.id })
        ]);
        if (!business || !shippingAddress || !card || !business.googleReviewUrl) {
            return res.status(400).json({ success: false, message: "Save your business, Google review, card, and shipping details before placing the order." });
        }

        const placedOrder = await Order.findOneAndUpdate(
            { _id: order._id, userId: req.user.id, shippingStatus: "pending", orderStatus: { $in: ["pending", "confirmed"] } },
            {
                $set: {
                    orderStatus: "processing",
                    shippingStatus: "processing",
                    shippingAddressId: shippingAddress._id,
                    shippingSnapshot: {
                        fullName: shippingAddress.fullName,
                        phone: shippingAddress.phone,
                        addressLine1: shippingAddress.addressLine1,
                        addressLine2: shippingAddress.addressLine2,
                        city: shippingAddress.city,
                        state: shippingAddress.state,
                        country: shippingAddress.country,
                        postalCode: shippingAddress.postalCode
                    }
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
