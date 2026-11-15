import { randomBytes } from "node:crypto";
import Order from "../models/order.model.js";
import Product from "../models/product.model.js";
import ReviewCard from "../models/reviewCard.model.js";
import ScanLog from "../models/scanLogs.model.js";
import Shipment from "../models/shipment.model.js";
import ShippingAddress from "../models/shippingAddress.model.js";
import SocialProfile from "../models/socialProfile.model.js";
import SocialProfileClick from "../models/socialProfileClick.model.js";
import Subscription from "../models/subscription.model.js";
import User from "../models/user.model.js";
import { configuration } from "../config/configuration.js";
import { getOwnedProductOrder } from "./googleReviewDashboard.controller.js";
import QRCode from "qrcode";

const PRODUCT_SLUG = "social-media-card";
const shippingFields = ["fullName", "phone", "alternatePhone", "addressLine1", "addressLine2", "city", "state", "country", "postalCode"];
const requiredShipping = ["fullName", "phone", "addressLine1", "city", "state", "postalCode"];

function validUrl(value) {
    try { const url = new URL(value); return ["https:", "http:"].includes(url.protocol); } catch { return false; }
}

function getScanInfo(req) {
    const userAgent = req.get("user-agent") || "";
    const deviceType = /ipad|tablet/i.test(userAgent) ? "tablet" : /mobile|android|iphone|ipod/i.test(userAgent) ? "mobile" : userAgent ? "desktop" : "unknown";
    const browser = /edg\//i.test(userAgent) ? "Edge" : /firefox\//i.test(userAgent) ? "Firefox" : /chrome\//i.test(userAgent) ? "Chrome" : /safari\//i.test(userAgent) ? "Safari" : "Unknown";
    return { deviceType, browser };
}

export async function getSocialMediaDashboard(req, res, next) {
    try {
        const order = await getOwnedProductOrder(req.user.id, PRODUCT_SLUG);
        if (!order) return res.status(403).json({ success: false, message: "An active Social Media Card subscription is required." });
        const [user, profile, card, shippingAddress, subscription, shipment] = await Promise.all([
            User.findById(req.user.id).select("name email profilePhoto"),
            SocialProfile.findOne({ orderId: order._id, userId: req.user.id }).lean(),
            ReviewCard.findOne({ orderId: order._id, userId: req.user.id, cardType: "social_media" }),
            order.shippingAddressId ? ShippingAddress.findOne({ _id: order.shippingAddressId, userId: req.user.id }) : null,
            Subscription.findOne({ orderId: order._id, userId: req.user.id }).sort({ createdAt: -1 }),
            Shipment.findOne({ orderId: order._id, userId: req.user.id }).select("courierName trackingNumber trackingUrl shipmentStatus shippedAt deliveredAt")
        ]);
        const cardData = card ? card.toObject() : null;
        if (cardData?.qrCodeUrl) cardData.qrCodeImage = await QRCode.toDataURL(cardData.qrCodeUrl, { errorCorrectionLevel: "M", margin: 2, width: 220 });
        return res.status(200).json({ success: true, data: {
            user,
            order: { id: order._id, orderNumber: order.orderNumber, orderStatus: order.orderStatus, paymentStatus: order.paymentStatus, shippingStatus: order.shippingStatus, shippingSnapshot: order.shippingSnapshot, shipment },
            profile: profile || { contactEmail: "", bio: "", links: [] },
            card: cardData,
            shippingAddress,
            subscription: subscription ? { status: subscription.status, currentPeriodEnd: subscription.currentPeriodEnd, nextBillingDate: subscription.nextBillingDate } : null
        } });
    } catch (error) { next(error); }
}

export async function saveSocialMediaSetup(req, res, next) {
    try {
        const order = await getOwnedProductOrder(req.user.id, PRODUCT_SLUG);
        if (!order) return res.status(403).json({ success: false, message: "An active Social Media Card subscription is required." });
        const { contactEmail = "", bio = "", links = [], shipping: shippingInput = {}, cardDesign = "classic", section = "" } = req.body || {};
        if (typeof contactEmail !== "string" || (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim()))) return res.status(400).json({ success: false, message: "Enter a valid contact email address." });
        if (typeof bio !== "string" || bio.trim().length > 500) return res.status(400).json({ success: false, message: "Bio must be 500 characters or fewer." });
        if (!Array.isArray(links) || links.length > 20) return res.status(400).json({ success: false, message: "Add up to 20 social links." });
        const normalizedLinks = [];
        for (const [index, link] of links.entries()) {
            const platform = typeof link?.platform === "string" ? link.platform.trim() : "";
            const url = typeof link?.url === "string" ? link.url.trim() : "";
            const label = typeof link?.label === "string" ? link.label.trim() : "";
            if (!platform || !url || !validUrl(url)) return res.status(400).json({ success: false, message: `Link ${index + 1}: add a platform and a valid http or https link.` });
            normalizedLinks.push({ platform, label, url });
        }
        if (!new Set(["classic", "review-gradient", "midnight"]).has(cardDesign)) return res.status(400).json({ success: false, message: "Choose a valid card design." });

        const shipping = Object.fromEntries(shippingFields.map((field) => [field, String(shippingInput[field] || "").trim()]));
        const hasShippingInput = shippingFields.filter((field) => field !== "country").some((field) => shipping[field]);
        const missingShipping = requiredShipping.some((field) => !shipping[field]);
        if (hasShippingInput && missingShipping) return res.status(400).json({ success: false, message: "Complete the required shipping details before saving." });
        if (section === "shipping" && missingShipping) return res.status(400).json({ success: false, message: "Complete the required shipping details before saving." });
        if (section === "shipping" && order.shippingStatus !== "pending") return res.status(409).json({ success: false, message: "Shipping details are locked after you place the order." });

        const profile = await SocialProfile.findOneAndUpdate(
            { userId: req.user.id, orderId: order._id },
            { $set: { contactEmail: contactEmail.trim().toLowerCase(), bio: bio.trim(), links: normalizedLinks } },
            { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
        );
        let shippingAddress = null;
        if (hasShippingInput && order.shippingStatus === "pending") {
            if (order.shippingAddressId) shippingAddress = await ShippingAddress.findOneAndUpdate({ _id: order.shippingAddressId, userId: req.user.id }, { $set: shipping }, { new: true, runValidators: true });
            if (!shippingAddress) {
                shippingAddress = await ShippingAddress.create({ ...shipping, userId: req.user.id, isDefault: true });
                order.shippingAddressId = shippingAddress._id;
            }
        } else if (order.shippingAddressId) shippingAddress = await ShippingAddress.findOne({ _id: order.shippingAddressId, userId: req.user.id });

        const user = await User.findById(req.user.id).select("name email");
        const clientUrl = (configuration.clientUrl || "http://localhost:5173").split(",")[0].replace(/\/$/, "");
        const existingCard = await ReviewCard.findOne({ orderId: order._id, userId: req.user.id, cardType: "social_media" });
        const publicCode = existingCard?.publicCode || randomBytes(8).toString("hex");
        const card = await ReviewCard.findOneAndUpdate(
            { orderId: order._id, userId: req.user.id, cardType: "social_media" },
            { $set: { cardType: "social_media", cardName: "Social Media Card", businessId: null, planId: order.planId, cardDesign, destinationUrl: `${clientUrl}/profile/${publicCode}` }, $setOnInsert: { orderId: order._id, userId: req.user.id, cardNumber: `SMC-${randomBytes(5).toString("hex").toUpperCase()}`, publicCode, status: "pending", qrCodeUrl: `${clientUrl}/profile/${publicCode}?source=qr` } },
            { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
        );
        const needsDetachBusiness = Boolean(order.businessId);
        if (needsDetachBusiness) order.businessId = null;
        if (shippingAddress || needsDetachBusiness) await order.save();
        return res.status(200).json({ success: true, message: "Social profile, card design, and shipping details saved.", data: { profile, card, shippingAddress, user } });
    } catch (error) { next(error); }
}

export async function placeSocialMediaOrder(req, res, next) {
    try {
        const order = await getOwnedProductOrder(req.user.id, PRODUCT_SLUG);
        if (!order) return res.status(403).json({ success: false, message: "An active Social Media Card subscription is required." });
        if (order.shippingStatus !== "pending" || ["processing", "completed"].includes(order.orderStatus)) return res.status(200).json({ success: true, message: "This card order has already been placed.", data: { orderNumber: order.orderNumber, shippingStatus: order.shippingStatus } });
        const [profile, shippingAddress, card] = await Promise.all([
            SocialProfile.findOne({ orderId: order._id, userId: req.user.id }),
            order.shippingAddressId ? ShippingAddress.findOne({ _id: order.shippingAddressId, userId: req.user.id }) : null,
            ReviewCard.findOne({ orderId: order._id, userId: req.user.id, cardType: "social_media" })
        ]);
        if (!profile || !profile.links.length || !shippingAddress || !card) return res.status(400).json({ success: false, message: "Add at least one social link and complete your shipping details before ordering." });
        order.orderStatus = "processing";
        order.shippingStatus = "processing";
        order.shippingSnapshot = { fullName: shippingAddress.fullName, phone: shippingAddress.phone, addressLine1: shippingAddress.addressLine1, addressLine2: shippingAddress.addressLine2, city: shippingAddress.city, state: shippingAddress.state, country: shippingAddress.country, postalCode: shippingAddress.postalCode };
        await order.save();
        return res.status(200).json({ success: true, message: "Your Social Media Card order has been placed.", data: { orderNumber: order.orderNumber, shippingStatus: order.shippingStatus } });
    } catch (error) { next(error); }
}

export async function getSocialMediaInsights(req, res, next) {
    try {
        const order = await getOwnedProductOrder(req.user.id, PRODUCT_SLUG);
        if (!order) return res.status(403).json({ success: false, message: "An active Social Media Card subscription is required." });
        const card = await ReviewCard.findOne({ orderId: order._id, userId: req.user.id, cardType: "social_media" }).select("_id");
        const period = ["week", "month", "year"].includes(req.query.period) ? req.query.period : "week";
        const end = new Date();
        const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()));
        let bucket = "day";
        const count = period === "week" ? 7 : period === "month" ? 30 : 12;
        if (period === "year") { bucket = "month"; start.setUTCDate(1); start.setUTCMonth(start.getUTCMonth() - 11); }
        else start.setUTCDate(start.getUTCDate() - count + 1);
        if (!card) return res.status(200).json({ success: true, data: { period, total: 0, qr: 0, nfc: 0, unique: 0, devices: [], browsers: [], linkClicks: 0, clickThroughRate: 0, popularLinks: [], chart: [] } });
        const dateFormat = bucket === "month" ? "%Y-%m" : "%Y-%m-%d";
        const [daily, totals, devices, browsers, clicks, uniqueClickGroups, popularLinks, clickDays] = await Promise.all([
            ScanLog.aggregate([{ $match: { cardId: card._id, scannedAt: { $gte: start, $lte: end } } }, { $group: { _id: { date: { $dateToString: { format: dateFormat, date: "$scannedAt", timezone: "UTC" } }, type: "$scanType" }, count: { $sum: 1 } } }]),
            ScanLog.aggregate([{ $match: { cardId: card._id, scannedAt: { $gte: start, $lte: end } } }, { $group: { _id: "$scanType", count: { $sum: 1 }, sessions: { $addToSet: { $cond: [{ $gt: [{ $strLenCP: { $ifNull: ["$sessionId", ""] } }, 0] }, "$sessionId", { $toString: "$_id" }] } } } }]),
            ScanLog.aggregate([{ $match: { cardId: card._id, scannedAt: { $gte: start, $lte: end } } }, { $group: { _id: "$deviceType", count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
            ScanLog.aggregate([{ $match: { cardId: card._id, scannedAt: { $gte: start, $lte: end } } }, { $group: { _id: "$browser", count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
            SocialProfileClick.countDocuments({ cardId: card._id, clickedAt: { $gte: start, $lte: end } }),
            SocialProfileClick.aggregate([{ $match: { cardId: card._id, clickedAt: { $gte: start, $lte: end } } }, { $group: { _id: { $cond: [{ $gt: [{ $strLenCP: { $ifNull: ["$sessionId", ""] } }, 0] }, "$sessionId", { $toString: "$_id" }] } } }, { $count: "count" }]),
            SocialProfileClick.aggregate([{ $match: { cardId: card._id, clickedAt: { $gte: start, $lte: end } } }, { $group: { _id: { platform: "$platform", url: "$url" }, count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 8 }]),
            SocialProfileClick.aggregate([{ $match: { cardId: card._id, clickedAt: { $gte: start, $lte: end } } }, { $group: { _id: { date: { $dateToString: { format: dateFormat, date: "$clickedAt", timezone: "UTC" } } }, count: { $sum: 1 } } }])
        ]);
        const points = new Map();
        for (const row of daily) {
            const dateKey = row._id.date;
            points.set(dateKey, { ...(points.get(dateKey) || { qr: 0, nfc: 0 }), [row._id.type]: row.count });
        }
        const clickMap = new Map(clickDays.map((row) => [row._id.date, row.count]));
        const chart = Array.from({ length: count }, (_, index) => {
            const day = new Date(start);
            if (bucket === "month") day.setUTCMonth(start.getUTCMonth() + index); else day.setUTCDate(start.getUTCDate() + index);
            const key = bucket === "month" ? `${day.getUTCFullYear()}-${String(day.getUTCMonth() + 1).padStart(2, "0")}` : `${day.getUTCFullYear()}-${String(day.getUTCMonth() + 1).padStart(2, "0")}-${String(day.getUTCDate()).padStart(2, "0")}`;
            const formatted = new Intl.DateTimeFormat("en-IN", bucket === "month" ? { month: "short", year: "2-digit", timeZone: "UTC" } : { day: "numeric", month: "short", timeZone: "UTC" }).format(day);
            const value = points.get(key) || { qr: 0, nfc: 0 };
            return { key, label: formatted, scans: value.qr + value.nfc, qr: value.qr, nfc: value.nfc, clicks: clickMap.get(key) || 0 };
        });
        const qr = totals.find((item) => item._id === "qr");
        const nfc = totals.find((item) => item._id === "nfc");
        const total = totals.reduce((sum, item) => sum + item.count, 0);
        const sessions = new Set(totals.flatMap((item) => item.sessions));
        const uniqueClickSessions = uniqueClickGroups[0]?.count || 0;
        return res.status(200).json({ success: true, data: { period, total, qr: qr?.count || 0, nfc: nfc?.count || 0, unique: sessions.size, devices: devices.map((item) => ({ name: item._id, count: item.count })), browsers: browsers.map((item) => ({ name: item._id, count: item.count })), linkClicks: clicks, clickThroughRate: sessions.size ? Math.round((uniqueClickSessions / sessions.size) * 100) : 0, popularLinks: popularLinks.map((item) => ({ platform: item._id.platform, url: item._id.url, clicks: item.count })), chart } });
    } catch (error) { next(error); }
}

export async function trackSocialProfileClick(req, res, next) {
    try {
        const publicCode = String(req.params.publicCode || "").toLowerCase();
        const card = await ReviewCard.findOne({ publicCode, cardType: "social_media" }).select("_id orderId userId status");
        if (!card || ["inactive", "blocked", "lost", "replaced"].includes(card.status)) return res.status(404).json({ success: false, message: "This profile is unavailable." });
        const [subscription, profile] = await Promise.all([
            Subscription.findOne({ orderId: card.orderId, userId: card.userId }).sort({ createdAt: -1 }),
            SocialProfile.findOne({ orderId: card.orderId, userId: card.userId }).lean()
        ]);
        const accessEndsAt = subscription?.currentPeriodEnd || subscription?.nextBillingDate;
        if (!subscription || !["active", "authenticated"].includes(subscription.status) || (subscription.cancelAtPeriodEnd && accessEndsAt && accessEndsAt <= new Date())) return res.status(410).json({ success: false, message: "This profile is no longer active." });
        const link = profile?.links?.find((item) => item._id.toString() === String(req.body?.linkId || ""));
        if (!link) return res.status(404).json({ success: false, message: "Social link was not found." });
        const { deviceType, browser } = getScanInfo(req);
        await SocialProfileClick.create({ cardId: card._id, orderId: card.orderId, userId: card.userId, linkId: link._id, platform: link.platform, url: link.url, sessionId: String(req.body?.sessionId || "").slice(0, 100), deviceType, browser });
        return res.status(200).json({ success: true });
    } catch (error) { next(error); }
}

export async function getPublicSocialProfile(req, res, next) {
    try {
        const publicCode = String(req.params.publicCode || "");
        if (!/^[a-f\d]{16}$/i.test(publicCode)) return res.status(404).json({ success: false, message: "This profile is unavailable." });
        const card = await ReviewCard.findOne({ publicCode: publicCode.toLowerCase(), cardType: "social_media" });
        if (!card || ["inactive", "blocked", "lost", "replaced"].includes(card.status)) return res.status(404).json({ success: false, message: "This profile is unavailable." });
        const [order, subscription] = await Promise.all([
            Order.findById(card.orderId),
            Subscription.findOne({ orderId: card.orderId, userId: card.userId }).sort({ createdAt: -1 })
        ]);
        if (!order || !subscription) return res.status(404).json({ success: false, message: "This profile is unavailable." });
        const accessEndsAt = subscription.currentPeriodEnd || subscription.nextBillingDate;
        if (["cancelled", "expired"].includes(subscription.status) || (subscription.cancelAtPeriodEnd && accessEndsAt && accessEndsAt <= new Date())) {
            return res.status(200).json({ success: true, data: { state: "subscription_ended" } });
        }
        if (!["active", "authenticated"].includes(subscription.status)) return res.status(404).json({ success: false, message: "This profile is unavailable." });
        const [user, profile] = await Promise.all([
            User.findById(card.userId).select("name profilePhoto"),
            SocialProfile.findOne({ orderId: order._id, userId: card.userId }).lean()
        ]);
        if (!user || !profile) return res.status(404).json({ success: false, message: "This profile is unavailable." });
        const source = req.query.source === "nfc" ? "nfc" : "qr";
        const scan = await ScanLog.create({ cardId: card._id, scanType: source, sessionId: String(req.query.sessionId || "").slice(0, 100), ...getScanInfo(req) });
        return res.status(200).json({ success: true, data: { state: "active", trackingId: scan._id, source, profile: { name: user.name, profilePhoto: user.profilePhoto, email: profile.contactEmail, bio: profile.bio, links: profile.links, cardDesign: card.cardDesign } } });
    } catch (error) { next(error); }
}
