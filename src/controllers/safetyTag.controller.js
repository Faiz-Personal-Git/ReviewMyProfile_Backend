import { randomBytes } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";
import { createShippingSnapshot, getShippingAddressForOrder } from "../services/shippingAddress.service.js";
import sharp from "sharp";
import { configuration } from "../config/configuration.js";
import SafetyTag from "../models/safetyTag.model.js";
import SafetyTagScan from "../models/safetyTagScan.model.js";
import Shipment from "../models/shipment.model.js";
import Subscription from "../models/subscription.model.js";
import User from "../models/user.model.js";
import { sendEmail } from "../services/email.service.js";
import { getOwnedProductOrder } from "./googleReviewDashboard.controller.js";

const tagTypes = {
    family: { slug: "family-safety-tag", name: "Family Safety Tag", photoLabel: "Profile photo", required: ["fullName", "emergencyContactNumber"] },
    pet: { slug: "pet-safety-tag", name: "Pet Safety Tag", photoLabel: "Pet photo", required: ["petName", "petType", "ownerName", "ownerContactNumber"] },
    vehicle: { slug: "vehicle-safety-tag", name: "Vehicle Safety Tag", photoLabel: "Vehicle photo", required: ["vehicleRegistrationNumber", "ownerName", "emergencyContactNumber"] },
    luggage: { slug: "luggage-safety-tag", name: "Luggage Safety Tag", photoLabel: "Profile photo", required: ["ownerName", "contactNumber"] }
};

const profileFields = {
    family: ["fullName", "emergencyContactName", "emergencyContactNumber", "emergencyContactNumberCountryCode", "secondaryEmergencyContactName", "secondaryEmergencyContactNumber", "secondaryEmergencyContactNumberCountryCode", "bloodGroup", "medicalConditions", "allergies", "currentMedications", "importantMedicalInformation", "additionalNotes"],
    pet: ["petName", "petType", "breed", "ageOrDateOfBirth", "gender", "ownerName", "ownerContactNumber", "ownerContactNumberCountryCode", "secondaryContactNumber", "secondaryContactNumberCountryCode", "medicalConditions", "allergies", "vaccinationInformation", "additionalNotes"],
    vehicle: ["vehicleType", "vehicleRegistrationNumber", "vehicleBrand", "vehicleModel", "vehicleColor", "ownerName", "emergencyContactNumber", "emergencyContactNumberCountryCode", "preferredContactMethod", "additionalNotes"],
    luggage: ["ownerName", "contactNumber", "contactNumberCountryCode", "secondaryContactNumber", "secondaryContactNumberCountryCode", "emailAddress", "luggageType", "luggageColor", "luggageBrand", "identificationDetails", "additionalNotes"]
};

const requiredShipping = ["fullName", "phone", "addressLine1", "city", "state", "postalCode"];
const uploadDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../uploads/safety-tags");

function getScanInfo(req) {
    const userAgent = req.get("user-agent") || "";
    const deviceType = /ipad|tablet/i.test(userAgent) ? "tablet" : /mobile|android|iphone|ipod/i.test(userAgent) ? "mobile" : userAgent ? "desktop" : "unknown";
    const browser = /edg\//i.test(userAgent) ? "Edge" : /firefox\//i.test(userAgent) ? "Firefox" : /chrome\//i.test(userAgent) ? "Chrome" : /safari\//i.test(userAgent) ? "Safari" : "Unknown";
    return { deviceType, browser };
}

function getAnalyticsRange(period) {
    const end = new Date();
    const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()));
    let bucket = "day";
    let count = period === "week" ? 7 : period === "month" ? 30 : 12;
    if (period === "year") { bucket = "month"; start.setUTCDate(1); start.setUTCMonth(start.getUTCMonth() - 11); }
    else start.setUTCDate(start.getUTCDate() - count + 1);
    return { start, end, bucket, count };
}

function getTagType(req, res) {
    const type = String(req.params.tagType || "").toLowerCase();
    if (!tagTypes[type]) { res.status(404).json({ success: false, message: "Safety tag type was not found." }); return null; }
    return type;
}

const safetySlugPattern = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
const reservedSafetySlugs = new Set(["signin", "signup", "dashboard", "safety", "review", "profile", "digital", "payment", "admin", "products", "family", "pet", "vehicle", "luggage"]);

function safetyProfileUrl(type, slug) {
    const clientUrl = (configuration.clientUrl || "http://localhost:5173").split(",")[0].replace(/\/$/, "");
    return `${clientUrl}/${type}/${encodeURIComponent(slug)}`;
}

async function suggestSafetySlug(value, currentTagId) {
    const base = String(value || "safety-tag").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 44) || "safety-tag";
    let candidate = base;
    let suffix = 2;
    const excluded = currentTagId ? { _id: { $ne: currentTagId } } : {};
    while (await SafetyTag.exists({ ...excluded, slug: candidate })) {
        candidate = `${base.slice(0, 46 - String(suffix).length)}-${suffix}`;
        suffix += 1;
    }
    return candidate;
}

export async function checkSafetyTagSlugAvailability(req, res, next) {
    try {
        const type = String(req.params.tagType || "").toLowerCase();
        if (!new Set(["family", "pet", "vehicle", "luggage"]).has(type)) return res.status(404).json({ success: false, message: "Slug checks are only available for safety tag profiles." });
        const { order, tag } = await getTagAndOrder(req.user.id, type);
        if (!order || !tag) return res.status(403).json({ success: false, message: `An active ${tagTypes[type].name} subscription is required.` });
        const slug = String(req.query.slug || "").trim().toLowerCase();
        if (slug.length < 3 || slug.length > 50 || !safetySlugPattern.test(slug)) return res.status(200).json({ success: true, data: { available: false, reason: "format" } });
        if (reservedSafetySlugs.has(slug)) return res.status(200).json({ success: true, data: { available: false, reason: "reserved" } });
        const belongsToTag = tag.slug === slug;
        const conflict = belongsToTag ? false : await SafetyTag.exists({ _id: { $ne: tag._id }, slug });
        return res.status(200).json({ success: true, data: { available: !conflict, reason: conflict ? "taken" : "available", suggestion: conflict ? await suggestSafetySlug(slug, tag._id) : "" } });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ success: false, message: "That safety tag URL was just claimed. Choose another slug and try again." });
        next(error);
    }
}

async function getTagAndOrder(userId, type) {
    const order = await getOwnedProductOrder(userId, tagTypes[type].slug);
    if (!order) return { order: null, tag: null };
    let tag = await SafetyTag.findOne({ userId, orderId: order._id, tagType: type });
    if (!tag) {
        const clientUrl = (configuration.clientUrl || "http://localhost:5173").split(",")[0].replace(/\/$/, "");
        const publicCode = randomBytes(8).toString("hex");
        const tagCode = `${type.slice(0, 3).toUpperCase()}-${randomBytes(5).toString("hex").toUpperCase()}`;
        tag = await SafetyTag.create({ userId, orderId: order._id, productSlug: tagTypes[type].slug, tagType: type, tagCode, publicCode, qrCodeUrl: `${clientUrl}/safety/${publicCode}?source=qr` });
    }
    return { order, tag };
}

function profileIsReady(tag, type) {
    return tagTypes[type].required.every((field) => String(tag[field] || "").trim());
}

export async function getSafetyTagDashboard(req, res, next) {
    try {
        const type = getTagType(req, res);
        if (!type) return;
        const { order, tag } = await getTagAndOrder(req.user.id, type);
        if (!order) return res.status(403).json({ success: false, message: `An active ${tagTypes[type].name} subscription is required.` });
        const [user, subscription, shipment] = await Promise.all([
            User.findById(req.user.id).select("name email"),
            Subscription.findOne({ orderId: order._id, userId: req.user.id }).sort({ createdAt: -1 }),
            Shipment.findOne({ orderId: order._id, userId: req.user.id }).select("courierName trackingNumber trackingUrl shipmentStatus shippedAt deliveredAt")
        ]);
        const tagData = tag.toObject();
        tagData.qrCodeImage = await QRCode.toDataURL(tag.qrCodeUrl, { errorCorrectionLevel: "M", margin: 2, width: 220 });
        return res.status(200).json({ success: true, data: {
            user, tag: tagData, type, typeName: tagTypes[type].name,
            order: { id: order._id, orderNumber: order.orderNumber, orderStatus: order.orderStatus, paymentStatus: order.paymentStatus, shippingStatus: order.shippingStatus, shipment },
            subscription: subscription ? { status: subscription.status, currentPeriodEnd: subscription.currentPeriodEnd, nextBillingDate: subscription.nextBillingDate } : null,
            profileReady: profileIsReady(tag, type)
        } });
    } catch (error) { next(error); }
}

export async function getSafetyTagInsights(req, res, next) {
    try {
        const type = getTagType(req, res);
        if (!type) return;
        const { order, tag } = await getTagAndOrder(req.user.id, type);
        if (!order || !tag) return res.status(403).json({ success: false, message: `An active ${tagTypes[type].name} subscription is required.` });
        const period = ["week", "month", "year"].includes(req.query.period) ? req.query.period : "week";
        const range = getAnalyticsRange(period);
        const scans = await SafetyTagScan.aggregate([
            { $match: { tagId: tag._id, userId: tag.userId, scannedAt: { $gte: range.start, $lte: range.end } } },
            { $group: { _id: { key: { $dateToString: { format: range.bucket === "month" ? "%Y-%m" : "%Y-%m-%d", date: "$scannedAt", timezone: "UTC" } }, type: "$scanType", device: "$deviceType", browser: "$browser", sessionId: "$sessionId" }, count: { $sum: 1 } } }
        ]);
        const dayBuckets = Array.from({ length: range.count }, (_, index) => {
            const date = new Date(range.start);
            if (range.bucket === "month") date.setUTCMonth(range.start.getUTCMonth() + index);
            else date.setUTCDate(range.start.getUTCDate() + index);
            const key = range.bucket === "month" ? `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}` : `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
            const label = new Intl.DateTimeFormat("en-IN", range.bucket === "month" ? { month: "short", year: "2-digit", timeZone: "UTC" } : { day: "numeric", month: "short", timeZone: "UTC" }).format(date);
            return { key, label, scans: 0, qr: 0, nfc: 0 };
        });
        const chartByKey = new Map(dayBuckets.map((entry) => [entry.key, entry]));
        const deviceCounts = new Map();
        const browserCounts = new Map();
        const sessions = new Set();
        let anonymousScans = 0;
        let qr = 0; let nfc = 0; let total = 0;
        for (const row of scans) {
            const key = row._id.key;
            const scanType = row._id.type;
            const count = row.count;
            total += count;
            if (scanType === "qr") qr += count; else nfc += count;
            const point = chartByKey.get(key);
            if (point) { point[scanType] += count; point.scans += count; }
            deviceCounts.set(row._id.device || "unknown", (deviceCounts.get(row._id.device || "unknown") || 0) + count);
            browserCounts.set(row._id.browser || "Unknown", (browserCounts.get(row._id.browser || "Unknown") || 0) + count);
            if (row._id.sessionId) sessions.add(row._id.sessionId);
            else anonymousScans += count;
        }
        const sortCounts = (counts) => [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
        return res.status(200).json({ success: true, data: { period, totals: { scans: total, uniqueVisitors: sessions.size + anonymousScans, qr, nfc }, chart: dayBuckets, devices: sortCounts(deviceCounts), browsers: sortCounts(browserCounts) } });
    } catch (error) { next(error); }
}

export async function saveSafetyTagSetup(req, res, next) {
    try {
        const type = getTagType(req, res);
        if (!type) return;
        const { order, tag } = await getTagAndOrder(req.user.id, type);
        if (!order) return res.status(403).json({ success: false, message: `An active ${tagTypes[type].name} subscription is required.` });
        const profile = req.body?.profile || {};
        if (["family", "pet", "vehicle", "luggage"].includes(type)) {
            const slug = typeof profile.slug === "string" ? profile.slug.trim().toLowerCase() : "";
            if (slug.length < 3 || slug.length > 50 || !safetySlugPattern.test(slug)) return res.status(400).json({ success: false, message: "Profile slug is required. Use 3–50 lowercase letters, numbers, dots, or hyphens." });
            if (reservedSafetySlugs.has(slug)) return res.status(400).json({ success: false, message: "That profile slug is reserved. Choose another one." });
            const conflict = await SafetyTag.exists({ _id: { $ne: tag._id }, slug });
            if (conflict) return res.status(409).json({ success: false, message: `That profile URL is already in use. Try ${await suggestSafetySlug(slug, tag._id)}.` });
            tag.slug = slug;
            const url = safetyProfileUrl(type, slug);
            tag.qrCodeUrl = `${url}?source=qr`;
            tag.destinationUrl = `${url}?source=nfc`;
        }
        for (const field of profileFields[type]) {
            const isCountryCode = field.endsWith("CountryCode");
            const value = typeof profile[field] === "string" ? (isCountryCode ? `+${profile[field].replace(/\D/g, "")}` : field.toLowerCase().includes("number") ? profile[field].replace(/\D/g, "") : profile[field].trim()) : "";
            if (isCountryCode && value && !/^\+\d{1,4}$/.test(value)) return res.status(400).json({ success: false, message: "Choose a valid phone country code." });
            if (!isCountryCode && /(?:number|phone)$/i.test(field) && value && !/^\d{4,15}$/.test(value)) return res.status(400).json({ success: false, message: "Phone fields accept digits only and require 4 to 15 digits." });
            if (field === "emailAddress" && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return res.status(400).json({ success: false, message: "Enter a valid email address." });
            tag[field] = value;
        }
        if (profile.profilePhoto !== undefined) {
            const photo = typeof profile.profilePhoto === "string" ? profile.profilePhoto.trim() : "";
            if (photo.length > 2000 || (photo && !photo.startsWith("/uploads/safety-tags/") && !/^https?:\/\//i.test(photo))) return res.status(400).json({ success: false, message: "Use a public photo link beginning with https:// or http://." });
            const previousPhoto = tag.profilePhoto;
            tag.profilePhoto = photo;
            if (previousPhoto !== photo && previousPhoto?.startsWith("/uploads/safety-tags/")) await unlink(path.join(uploadDirectory, path.basename(previousPhoto))).catch(() => {});
        }
        if (profile.coverPhoto !== undefined) {
            const cover = typeof profile.coverPhoto === "string" ? profile.coverPhoto.trim() : "";
            if (cover.length > 2000 || (cover && !cover.startsWith("/uploads/safety-tags/") && !/^https?:\/\//i.test(cover))) return res.status(400).json({ success: false, message: "Use a valid cover photo link beginning with https:// or http://." });
            const previousCover = tag.coverPhoto;
            tag.coverPhoto = cover;
            if (previousCover !== cover && previousCover?.startsWith("/uploads/safety-tags/")) await unlink(path.join(uploadDirectory, path.basename(previousCover))).catch(() => {});
        }
        if (type === "vehicle" && !["call", "sms", "whatsapp", "email"].includes(tag.preferredContactMethod)) tag.preferredContactMethod = "call";
        if (profile.theme !== undefined) {
            if (!["essential", "responder", "midnight"].includes(profile.theme)) return res.status(400).json({ success: false, message: "Choose an available safety profile template." });
            tag.theme = profile.theme;
        }
        if (profile.themeColor !== undefined) {
            const themeColor = String(profile.themeColor).toLowerCase();
            if (!["#16834a", "#a3423b", "#425f93", "#827b70"].includes(themeColor)) return res.status(400).json({ success: false, message: "Choose an available safety profile color." });
            tag.themeColor = themeColor;
        }
        if (profile.builderConfig !== undefined) {
            if (profile.builderConfig === null) {
                tag.builderConfig = null;
            } else if (typeof profile.builderConfig === "object" && !Array.isArray(profile.builderConfig) && Buffer.byteLength(JSON.stringify(profile.builderConfig)) <= 150000) {
                tag.builderConfig = profile.builderConfig;
            } else {
                return res.status(400).json({ success: false, message: "Invalid template customization data." });
            }
        }

        tag.status = profileIsReady(tag, type) ? "active" : "pending";
        await tag.save();
        await SafetyTag.updateOne({ _id: tag._id }, { $unset: { previousSlugs: 1 } });
        return res.status(200).json({ success: true, message: "Safety tag profile saved.", data: { tag, profileReady: profileIsReady(tag, type) } });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ success: false, message: "That profile URL was just claimed. Choose another slug and try again." });
        next(error);
    }
}

export async function uploadSafetyTagPhoto(req, res, next) {
    let savedFile = "";
    try {
        const type = getTagType(req, res);
        if (!type) return;
        if (!req.file) return res.status(400).json({ success: false, message: "Choose a JPG, PNG, or WebP photo to upload." });
        const { order, tag } = await getTagAndOrder(req.user.id, type);
        if (!order) return res.status(403).json({ success: false, message: `An active ${tagTypes[type].name} subscription is required.` });
        const image = await sharp(req.file.buffer, { limitInputPixels: 40_000_000 }).rotate().resize({ width: 1000, height: 1000, fit: "inside", withoutEnlargement: true }).webp({ quality: 80, effort: 4 }).toBuffer();
        await mkdir(uploadDirectory, { recursive: true });
        const filename = `${randomBytes(16).toString("hex")}.webp`;
        savedFile = path.join(uploadDirectory, filename);
        await writeFile(savedFile, image, { flag: "wx" });
        const previousPhoto = tag.profilePhoto;
        tag.profilePhoto = `/uploads/safety-tags/${filename}`;
        await tag.save();
        if (previousPhoto?.startsWith("/uploads/safety-tags/")) await unlink(path.join(uploadDirectory, path.basename(previousPhoto))).catch(() => {});
        return res.status(200).json({ success: true, message: `${tagTypes[type].photoLabel} uploaded and compressed.`, data: { profilePhoto: tag.profilePhoto } });
    } catch (error) {
        if (savedFile) await unlink(savedFile).catch(() => {});
        if (/unsupported image format|Input buffer contains|pixel limit/i.test(error.message || "")) { error.statusCode = 400; error.message = "This image could not be processed. Choose a valid JPG, PNG, or WebP image."; }
        next(error);
    }
}

export async function uploadSafetyTagCoverPhoto(req, res, next) {
    let savedFile = "";
    try {
        const type = getTagType(req, res);
        if (!type) return;
        if (!req.file) return res.status(400).json({ success: false, message: "Choose a JPG, PNG, or WebP image to upload." });
        const { order, tag } = await getTagAndOrder(req.user.id, type);
        if (!order) return res.status(403).json({ success: false, message: `An active ${tagTypes[type].name} subscription is required.` });
        const image = await sharp(req.file.buffer, { limitInputPixels: 40_000_000 }).rotate().resize({ width: 1600, height: 1000, fit: "inside", withoutEnlargement: true }).webp({ quality: 82, effort: 4 }).toBuffer();
        await mkdir(uploadDirectory, { recursive: true });
        const filename = `${randomBytes(16).toString("hex")}.webp`;
        savedFile = path.join(uploadDirectory, filename);
        await writeFile(savedFile, image, { flag: "wx" });
        const previousCover = tag.coverPhoto;
        tag.coverPhoto = `/uploads/safety-tags/${filename}`;
        await tag.save();
        if (previousCover?.startsWith("/uploads/safety-tags/")) await unlink(path.join(uploadDirectory, path.basename(previousCover))).catch(() => {});
        return res.status(200).json({ success: true, message: "Cover image uploaded.", data: { coverPhoto: tag.coverPhoto } });
    } catch (error) {
        if (savedFile) await unlink(savedFile).catch(() => {});
        if (/unsupported image format|Input buffer contains|pixel limit/i.test(error.message || "")) { error.statusCode = 400; error.message = "This image could not be processed. Choose a valid JPG, PNG, or WebP image."; }
        next(error);
    }
}

export async function placeSafetyTagOrder(req, res, next) {
    try {
        const type = getTagType(req, res);
        if (!type) return;
        const { order, tag } = await getTagAndOrder(req.user.id, type);
        if (!order) return res.status(403).json({ success: false, message: `An active ${tagTypes[type].name} subscription is required.` });
        if (order.shippingStatus !== "pending" || ["processing", "completed"].includes(order.orderStatus)) return res.status(200).json({ success: true, message: "This safety tag order has already been placed.", data: { orderNumber: order.orderNumber, shippingStatus: order.shippingStatus } });
        if (!profileIsReady(tag, type)) return res.status(400).json({ success: false, message: "Fill in the required safety tag name and contact details first." });
        const shippingAddress = await getShippingAddressForOrder(req.user.id, order);
        if (!shippingAddress || requiredShipping.some((field) => !shippingAddress[field])) return res.status(400).json({ success: false, message: "Add and save your shipping address in the Master Dashboard before placing the order." });
        order.orderStatus = "processing";
        order.shippingStatus = "processing";
        order.shippingAddressId = shippingAddress._id;
        order.shippingSnapshot = createShippingSnapshot(shippingAddress);
        await order.save();
        return res.status(200).json({ success: true, message: "Your safety tag order has been placed.", data: { orderNumber: order.orderNumber, shippingStatus: order.shippingStatus } });
    } catch (error) { next(error); }
}

export async function getPublicSafetyTag(req, res, next) {
    try {
        const publicCode = String(req.params.publicCode || "").toLowerCase();
        const isLegacyCode = /^[a-f\d]{16}$/.test(publicCode);
        if (!isLegacyCode && (!safetySlugPattern.test(publicCode) || publicCode.length > 50)) return res.status(404).json({ success: false, message: "This safety tag is unavailable." });
        const tag = await SafetyTag.findOne({ status: "active", ...(isLegacyCode ? { publicCode } : { tagType: { $in: ["family", "pet", "vehicle", "luggage"] }, slug: publicCode }) });
        if (!tag) return res.status(404).json({ success: false, message: "This safety tag is unavailable." });
        const order = await getOwnedProductOrder(tag.userId, tag.productSlug);
        if (!order || !order._id.equals(tag.orderId)) return res.status(410).json({ success: true, data: { state: "subscription_ended", type: tag.tagType } });
        const { deviceType, browser } = getScanInfo(req);
        const scanType = req.query.source === "nfc" ? "nfc" : "qr";
        await SafetyTagScan.create({ tagId: tag._id, userId: tag.userId, productSlug: tag.productSlug, scanType, sessionId: String(req.query.sessionId || "").slice(0, 100), deviceType, browser });

        const ipCity = String(req.headers["cf-ipcity"] || req.headers["x-vercel-ip-city"] || "").trim();
        const ipCountry = String(req.headers["cf-ipcountry"] || req.headers["x-vercel-ip-country"] || "").trim();
        const approxLoc = [ipCity, ipCountry].filter(Boolean).join(", ");
        User.findById(tag.userId).select("email").lean().then((owner) => {
            if (!owner?.email) return;
            const label = tagTypes[tag.tagType]?.name || "Safety Tag";
            const subject = `Your ${label} was just ${scanType === "nfc" ? "tapped" : "scanned"}${approxLoc ? ` near ${approxLoc}` : ""}`;
            const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:480px;margin:0 auto;padding:20px;border:1px solid #ece4d2;border-radius:12px;background:#fffdf8;color:#1e1d1a;"><h3 style="margin:0 0 6px;">${subject}</h3><p style="margin:0;color:#6b6559;font-size:13.5px;">Device: ${deviceType || "Unknown"} · Browser: ${browser || "Unknown"}${approxLoc ? ` · Approx location: ${approxLoc}` : ""}</p></div>`;
            return sendEmail({ to: owner.email, subject, html });
        }).catch(() => {});
        return res.status(200).json({ success: true, data: { state: "active", type: tag.tagType, typeName: tagTypes[tag.tagType].name, source: req.query.source === "nfc" ? "nfc" : "qr", tagCode: tag.tagCode, profilePhoto: tag.profilePhoto, coverPhoto: tag.coverPhoto || "", theme: tag.theme || "essential", themeColor: tag.themeColor || "#16834a", builderConfig: tag.builderConfig || null, profile: Object.fromEntries([...profileFields[tag.tagType], "profilePhoto", "coverPhoto"].map((field) => [field, tag[field]])) } });
    } catch (error) { next(error); }
}
