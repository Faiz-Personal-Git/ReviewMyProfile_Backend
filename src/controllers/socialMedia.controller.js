import { randomBytes } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import Order from "../models/order.model.js";
import Product from "../models/product.model.js";
import ReviewCard from "../models/reviewCard.model.js";
import ScanLog from "../models/scanLogs.model.js";
import Shipment from "../models/shipment.model.js";
import SocialProfile from "../models/socialProfile.model.js";
import SocialProfileClick from "../models/socialProfileClick.model.js";
import Subscription from "../models/subscription.model.js";
import User from "../models/user.model.js";
import { configuration } from "../config/configuration.js";
import { getOwnedProductOrder } from "./googleReviewDashboard.controller.js";
import QRCode from "qrcode";
import { createShippingSnapshot, getShippingAddressForOrder } from "../services/shippingAddress.service.js";

const SOCIAL_PROFILE_THEMES = {
    terracotta: {
        theme: "Burnt Sienna",
        themeColor: "#B86645",
    },
    champagne: {
        theme: "Champagne Gold",
        themeColor: "#B99A62",
    },
    emerald: {
        theme: "Deep Emerald",
        themeColor: "#3F7565",
    },
    navy: {
        theme: "Midnight Navy",
        themeColor: "#4D647D",
    },
    plum: {
        theme: "Royal Plum",
        themeColor: "#806078",
    },
    espresso: {
        theme: "Espresso",
        themeColor: "#795D4D",
    },
    charcoal: {
        theme: "Graphite",
        themeColor: "#59615E",
    },
    rose: {
        theme: "Dusty Rose",
        themeColor: "#A66F73",
    },
    white: {
        theme: "Pure White",
        themeColor: "#FFFFFF",
    },
    black: {
        theme: "Midnight Black",
        themeColor: "#111311",
    },
};

const PRODUCT_SLUG = "social-media-card";
const profileImageDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../uploads/social-profiles");

function slugBase(value) {
    const normalized = String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    return normalized.replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "").slice(0, 90);
}

async function uniqueSocialSlug(displayName, profileId, userId) {
    const base = slugBase(displayName) || `social.${String(userId).slice(-8)}`;
    let candidate = base;
    let suffix = 2;
    while (await SocialProfile.exists({ ...(profileId ? { _id: { $ne: profileId } } : {}), slug: candidate })) {
        candidate = `${base.slice(0, 96 - String(suffix).length)}-${suffix}`;
        suffix += 1;
    }
    return candidate;
}

const SOCIAL_SLUG_PATTERN = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
const SOCIAL_RESERVED_SLUGS = new Set(["signin", "signup", "dashboard", "safety", "review", "profile", "digital", "payment", "admin", "products", "social"]);

export async function checkSocialSlugAvailability(req, res, next) {
    try {
        const order = await getOwnedProductOrder(req.user.id, PRODUCT_SLUG);
        if (!order) return res.status(403).json({ success: false, message: "An active Social Media Card subscription is required." });
        const slug = String(req.query.slug || "").trim().toLowerCase();
        if (slug.length < 3 || slug.length > 50 || !SOCIAL_SLUG_PATTERN.test(slug)) return res.status(200).json({ success: true, data: { available: false, reason: "format" } });
        if (SOCIAL_RESERVED_SLUGS.has(slug)) return res.status(200).json({ success: true, data: { available: false, reason: "reserved" } });
        const currentProfile = await SocialProfile.findOne({ userId: req.user.id, orderId: order._id }).select("_id slug");
        const belongsToCurrentProfile = currentProfile?.slug === slug;
        const conflict = belongsToCurrentProfile ? false : await SocialProfile.exists({ slug });
        return res.status(200).json({ success: true, data: { available: !conflict, reason: conflict ? "taken" : "available", suggestion: conflict ? await uniqueSocialSlug(slug, currentProfile?._id, req.user.id) : "" } });
    } catch (error) { next(error); }
}

function socialProfileUrl(slug) {
    const clientUrl = (configuration.clientUrl || "http://localhost:5173").split(",")[0].replace(/\/$/, "");
    return `${clientUrl}/social/${encodeURIComponent(slug)}`;
}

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

        if (!order) {
            return res.status(403).json({
                success: false,
                message: "An active Social Media Card subscription is required.",
            });
        }

        const [user, storedProfile, card, subscription, shipment] =
            await Promise.all([
                User.findById(req.user.id).select("name email profilePhoto"),

                SocialProfile.findOne({
                    orderId: order._id,
                    userId: req.user.id,
                }),

                ReviewCard.findOne({
                    orderId: order._id,
                    userId: req.user.id,
                    cardType: "social_media",
                }),

                Subscription.findOne({
                    orderId: order._id,
                    userId: req.user.id,
                }).sort({ createdAt: -1 }),

                Shipment.findOne({
                    orderId: order._id,
                    userId: req.user.id,
                }).select(
                    "courierName trackingNumber trackingUrl shipmentStatus shippedAt deliveredAt"
                ),
            ]);

        let profile = storedProfile;

        if (profile && !profile.slug) {
            profile.slug = await uniqueSocialSlug(
                profile.displayName || user?.name,
                profile._id,
                req.user.id
            );

            await profile.save();
        }

        if (profile && card) {
            const url = socialProfileUrl(profile.slug);

            if (
                card.destinationUrl !== `${url}?source=nfc` ||
                card.qrCodeUrl !== `${url}?source=qr`
            ) {
                card.destinationUrl = `${url}?source=nfc`;
                card.qrCodeUrl = `${url}?source=qr`;

                await card.save();
            }
        }

        const cardData = card ? card.toObject() : null;

        if (cardData?.qrCodeUrl) {
            cardData.qrCodeImage = await QRCode.toDataURL(cardData.qrCodeUrl, {
                errorCorrectionLevel: "M",
                margin: 2,
                width: 220,
            });
        }

        return res.status(200).json({
            success: true,
            data: {
                user,

                order: {
                    id: order._id,
                    orderNumber: order.orderNumber,
                    orderStatus: order.orderStatus,
                    paymentStatus: order.paymentStatus,
                    shippingStatus: order.shippingStatus,
                    shippingSnapshot: order.toObject({ getters: true }).shippingSnapshot,
                    shipment,
                },

                profile: profile
                    ? {
                        name: profile.displayName,
                        profilePhoto: profile.profilePhoto,
                        coverPhoto: profile.coverPhoto || "",
                        slug: profile.slug,
                        email: profile.contactEmail,
                        bio: profile.bio,
                        links: profile.links,
                        cardDesign: card?.cardDesign,
                        themeId: profile.themeId || "emerald",
                        theme: profile.theme || "Deep Emerald",
                        themeColor: profile.themeColor || "#3F7565",
                        builderConfig: profile.builderConfig || null,
                    }
                    : {
                        name: "",
                        profilePhoto: "",
                        coverPhoto: "",
                        slug: "",
                        email: "",
                        bio: "",
                        links: [],
                        cardDesign: card?.cardDesign,
                        themeId: "emerald",
                        theme: "Deep Emerald",
                        themeColor: "#3F7565",
                        builderConfig: null,
                    },

                card: cardData,

                subscription: subscription
                    ? {
                        status: subscription.status,
                        currentPeriodEnd: subscription.currentPeriodEnd,
                        nextBillingDate: subscription.nextBillingDate,
                    }
                    : null,
            },
        });
    } catch (error) {
        next(error);
    }
}

export async function saveSocialMediaSetup(req, res, next) {
    try {
        const order = await getOwnedProductOrder(req.user.id, PRODUCT_SLUG);
        if (!order) return res.status(403).json({ success: false, message: "An active Social Media Card subscription is required." });
        const {
            displayName = "",
            slug: submittedSlug = "",
            profilePhoto = "",
            coverPhoto = "",
            contactEmail = "",
            bio = "",
            links = [],

            themeId = "emerald",
            theme = "",
            themeColor = "",
            builderConfig,
        } = req.body || {};
        const selectedTheme = SOCIAL_PROFILE_THEMES[themeId];

        if (!selectedTheme) {
            return res.status(400).json({
                success: false,
                message: "Invalid profile theme selected.",
            });
        }
        if (typeof displayName !== "string" || !displayName.trim() || displayName.trim().length > 100) return res.status(400).json({ success: false, message: "Enter a public profile name of 100 characters or fewer." });
        const requestedSlug = typeof submittedSlug === "string" ? submittedSlug.trim().toLowerCase() : "";
        if (requestedSlug.length < 3 || requestedSlug.length > 50 || !SOCIAL_SLUG_PATTERN.test(requestedSlug)) return res.status(400).json({ success: false, message: "Slug must be 3–50 characters, start and end with a letter or number, and use only lowercase letters, numbers, dots, and hyphens." });
        if (SOCIAL_RESERVED_SLUGS.has(requestedSlug)) return res.status(400).json({ success: false, message: "That slug is reserved. Choose another one." });
        if (typeof profilePhoto !== "string" || profilePhoto.length > 2000 || (profilePhoto && !validUrl(profilePhoto) && !/^\/uploads\/social-profiles\/[a-f\d]{32}\.webp$/i.test(profilePhoto))) return res.status(400).json({ success: false, message: "Choose a valid public profile image." });
        if (typeof coverPhoto !== "string" || coverPhoto.length > 2000 || (coverPhoto && !validUrl(coverPhoto) && !/^\/uploads\/social-profiles\/[a-f\d]{32}\.webp$/i.test(coverPhoto))) return res.status(400).json({ success: false, message: "Choose a valid cover image." });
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
        let existingProfile = await SocialProfile.findOne({ userId: req.user.id, orderId: order._id });
        const slugConflict = await SocialProfile.exists({ ...(existingProfile ? { _id: { $ne: existingProfile._id } } : {}), slug: requestedSlug });
        if (slugConflict) return res.status(409).json({ success: false, message: `That profile URL is already in use. Try ${await uniqueSocialSlug(requestedSlug, existingProfile?._id, req.user.id)}.` });
        let profile;
        for (let attempt = 0; attempt < 3; attempt += 1) {
            try {
                profile = await SocialProfile.findOneAndUpdate(
                    { userId: req.user.id, orderId: order._id },
                    {
                        $set: {
                            slug: requestedSlug,
                            displayName: displayName.trim(),
                            profilePhoto: profilePhoto.trim(),
                            coverPhoto: coverPhoto.trim(),
                            contactEmail: contactEmail.trim().toLowerCase(),
                            bio: bio.trim(),
                            links: normalizedLinks,

                            // Profile theme
                            themeId,
                            theme: selectedTheme.theme,
                            themeColor: selectedTheme.themeColor,
                            ...(builderConfig === null
                                ? { builderConfig: null }
                                : builderConfig &&
                                  typeof builderConfig === "object" &&
                                  !Array.isArray(builderConfig) &&
                                  Buffer.byteLength(JSON.stringify(builderConfig)) <= 150000
                                    ? { builderConfig }
                                    : {}),
                        },
                        $unset: {
                            previousSlugs: 1
                        }
                    },
                    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
                );
                break;
            } catch (error) {
                if (error.code !== 11000) throw error;
                existingProfile = await SocialProfile.findOne({ userId: req.user.id, orderId: order._id });
                const nowConflicts = await SocialProfile.exists({ ...(existingProfile ? { _id: { $ne: existingProfile._id } } : {}), slug: requestedSlug });
                if (nowConflicts) return res.status(409).json({ success: false, message: `That profile URL is already in use. Try ${await uniqueSocialSlug(requestedSlug, existingProfile?._id, req.user.id)}.` });
                if (attempt === 2) throw error;
            }
        }
        const user = await User.findById(req.user.id).select("name email");
        const existingCard = await ReviewCard.findOne({ orderId: order._id, userId: req.user.id, cardType: "social_media" });
        const publicCode = existingCard?.publicCode || randomBytes(8).toString("hex");
        const profileUrl = socialProfileUrl(profile.slug);
        const cardDesign = existingCard?.cardDesign || "classic";
        const card = await ReviewCard.findOneAndUpdate(
            { orderId: order._id, userId: req.user.id, cardType: "social_media" },
            { $set: { cardType: "social_media", cardName: "Social Media Card", businessId: null, planId: order.planId, cardDesign, destinationUrl: `${profileUrl}?source=nfc`, qrCodeUrl: `${profileUrl}?source=qr` }, $setOnInsert: { orderId: order._id, userId: req.user.id, cardNumber: `SMC-${randomBytes(5).toString("hex").toUpperCase()}`, publicCode, status: "pending" } },
            { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
        );
        const needsDetachBusiness = Boolean(order.businessId);
        if (needsDetachBusiness) order.businessId = null;
        if (needsDetachBusiness) await order.save();
        return res.status(200).json({ success: true, message: "Social profile and card design saved.", data: { profile, card, user } });
    } catch (error) { next(error); }
}

export async function uploadSocialProfilePhoto(req, res, next) {
    let savedFile = "";
    try {
        if (!req.file) return res.status(400).json({ success: false, message: "Choose a JPG, PNG, or WebP image to upload." });
        const order = await getOwnedProductOrder(req.user.id, PRODUCT_SLUG);
        if (!order) return res.status(403).json({ success: false, message: "An active Social Media Card subscription is required." });
        const profile = await SocialProfile.findOneAndUpdate(
            { userId: req.user.id, orderId: order._id },
            { $setOnInsert: { userId: req.user.id, orderId: order._id } },
            { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
        );
        const image = await sharp(req.file.buffer, { limitInputPixels: 40_000_000 }).rotate().resize({ width: 1000, height: 1000, fit: "inside", withoutEnlargement: true }).webp({ quality: 80, effort: 4 }).toBuffer();
        await mkdir(profileImageDirectory, { recursive: true });
        const filename = `${randomBytes(16).toString("hex")}.webp`;
        savedFile = path.join(profileImageDirectory, filename);
        await writeFile(savedFile, image, { flag: "wx" });
        const previousPhoto = profile.profilePhoto;
        profile.profilePhoto = `/uploads/social-profiles/${filename}`;
        await profile.save();
        if (previousPhoto?.startsWith("/uploads/social-profiles/")) await unlink(path.join(profileImageDirectory, path.basename(previousPhoto))).catch(() => { });
        return res.status(200).json({ success: true, message: "Social profile image uploaded.", data: { profilePhoto: profile.profilePhoto } });
    } catch (error) {
        if (savedFile) await unlink(savedFile).catch(() => { });
        if (/unsupported image format|Input buffer contains|pixel limit/i.test(error.message || "")) { error.statusCode = 400; error.message = "This image could not be processed. Choose a valid JPG, PNG, or WebP image."; }
        next(error);
    }
}

export async function uploadSocialCoverPhoto(req, res, next) {
    let savedFile = "";
    try {
        if (!req.file) return res.status(400).json({ success: false, message: "Choose a JPG, PNG, or WebP image to upload." });
        const order = await getOwnedProductOrder(req.user.id, PRODUCT_SLUG);
        if (!order) return res.status(403).json({ success: false, message: "An active Social Media Card subscription is required." });
        const profile = await SocialProfile.findOneAndUpdate(
            { userId: req.user.id, orderId: order._id },
            { $setOnInsert: { userId: req.user.id, orderId: order._id } },
            { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
        );
        const image = await sharp(req.file.buffer, { limitInputPixels: 40_000_000 }).rotate().resize({ width: 1600, height: 1000, fit: "inside", withoutEnlargement: true }).webp({ quality: 82, effort: 4 }).toBuffer();
        await mkdir(profileImageDirectory, { recursive: true });
        const filename = `${randomBytes(16).toString("hex")}.webp`;
        savedFile = path.join(profileImageDirectory, filename);
        await writeFile(savedFile, image, { flag: "wx" });
        const previousCover = profile.coverPhoto;
        profile.coverPhoto = `/uploads/social-profiles/${filename}`;
        await profile.save();
        if (previousCover?.startsWith("/uploads/social-profiles/")) await unlink(path.join(profileImageDirectory, path.basename(previousCover))).catch(() => { });
        return res.status(200).json({ success: true, message: "Cover image uploaded.", data: { coverPhoto: profile.coverPhoto } });
    } catch (error) {
        if (savedFile) await unlink(savedFile).catch(() => { });
        if (/unsupported image format|Input buffer contains|pixel limit/i.test(error.message || "")) { error.statusCode = 400; error.message = "This image could not be processed. Choose a valid JPG, PNG, or WebP image."; }
        next(error);
    }
}

export async function placeSocialMediaOrder(req, res, next) {
    try {
        const order = await getOwnedProductOrder(req.user.id, PRODUCT_SLUG);
        if (!order) return res.status(403).json({ success: false, message: "An active Social Media Card subscription is required." });
        if (order.shippingStatus !== "pending" || ["processing", "completed"].includes(order.orderStatus)) return res.status(200).json({ success: true, message: "This card order has already been placed.", data: { orderNumber: order.orderNumber, shippingStatus: order.shippingStatus } });
        const [profile, card] = await Promise.all([
            SocialProfile.findOne({ orderId: order._id, userId: req.user.id }),
            ReviewCard.findOne({ orderId: order._id, userId: req.user.id, cardType: "social_media" })
        ]);
        const shippingAddress = await getShippingAddressForOrder(req.user.id, order);
        if (!profile || !profile.displayName || !profile.links.length || !shippingAddress || !card) return res.status(400).json({ success: false, message: "Add your public display name and a social link, then save a shipping address in the Master Dashboard before ordering." });
        order.orderStatus = "processing";
        order.shippingStatus = "processing";
        order.shippingAddressId = shippingAddress._id;
        order.shippingSnapshot = createShippingSnapshot(shippingAddress);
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
        const key = String(req.params.publicCode || "").toLowerCase();
        if (!/^[a-z0-9.-]{2,64}$/i.test(key)) return res.status(404).json({ success: false, message: "This profile is unavailable." });
        const slugProfile = await SocialProfile.findOne({ slug: key }).select("orderId userId");
        const card = await ReviewCard.findOne({ cardType: "social_media", ...(slugProfile ? { orderId: slugProfile.orderId, userId: slugProfile.userId } : { publicCode: key }) }).select("_id orderId userId status");
        if (!card || ["inactive", "blocked", "lost", "replaced"].includes(card.status)) return res.status(404).json({ success: false, message: "This profile is unavailable." });
        const [subscription, profile] = await Promise.all([
            Subscription.findOne({ orderId: card.orderId, userId: card.userId }).sort({ createdAt: -1 }),
            SocialProfile.findOne({ orderId: card.orderId, userId: card.userId })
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
        const key = String(req.params.publicCode || "").toLowerCase();
        if (!/^[a-z0-9.-]{2,64}$/i.test(key)) return res.status(404).json({ success: false, message: "This profile is unavailable." });
        const matchedProfile = await SocialProfile.findOne({ slug: key }).select("orderId userId");
        const card = await ReviewCard.findOne({ cardType: "social_media", ...(matchedProfile ? { orderId: matchedProfile.orderId, userId: matchedProfile.userId } : { publicCode: key }) });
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
        const profile = await SocialProfile.findOne({ orderId: order._id, userId: card.userId });
        if (!profile) return res.status(404).json({ success: false, message: "This profile is unavailable." });
        const source = req.query.source === "nfc" ? "nfc" : "qr";
        const scan = await ScanLog.create({ cardId: card._id, scanType: source, sessionId: String(req.query.sessionId || "").slice(0, 100), ...getScanInfo(req) });
        return res.status(200).json({
            success: true, data: {
                state: "active", trackingId: scan._id, source, profile: {
                    name: profile.displayName,
                    profilePhoto: profile.profilePhoto,
                    coverPhoto: profile.coverPhoto || "",
                    slug: profile.slug,
                    email: profile.contactEmail,
                    bio: profile.bio,
                    links: profile.links,
                    cardDesign: card.cardDesign,
                    themeId: profile.themeId,
                    theme: profile.theme,
                    themeColor: profile.themeColor,
                    builderConfig: profile.builderConfig || null
                }
            }
        });
    } catch (error) { next(error); }
}
