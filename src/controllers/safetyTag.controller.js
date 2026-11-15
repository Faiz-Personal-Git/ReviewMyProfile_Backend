import { randomBytes } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";
import sharp from "sharp";
import { configuration } from "../config/configuration.js";
import SafetyTag from "../models/safetyTag.model.js";
import SafetyTagScan from "../models/safetyTagScan.model.js";
import Shipment from "../models/shipment.model.js";
import ShippingAddress from "../models/shippingAddress.model.js";
import Subscription from "../models/subscription.model.js";
import User from "../models/user.model.js";
import { getOwnedProductOrder } from "./googleReviewDashboard.controller.js";

const tagTypes = {
    family: { slug: "family-safety-tag", name: "Family Safety Tag", photoLabel: "Profile photo", required: ["fullName", "emergencyContactNumber"] },
    pet: { slug: "pet-safety-tag", name: "Pet Safety Tag", photoLabel: "Pet photo", required: ["petName", "petType", "ownerName", "ownerContactNumber"] },
    vehicle: { slug: "vehicle-safety-tag", name: "Vehicle Safety Tag", photoLabel: "Vehicle photo", required: ["vehicleRegistrationNumber", "ownerName", "emergencyContactNumber"] },
    luggage: { slug: "luggage-safety-tag", name: "Luggage Safety Tag", photoLabel: "Profile photo", required: ["ownerName", "contactNumber"] }
};

const profileFields = {
    family: ["fullName", "emergencyContactName", "emergencyContactNumber", "secondaryEmergencyContactName", "secondaryEmergencyContactNumber", "bloodGroup", "medicalConditions", "allergies", "currentMedications", "importantMedicalInformation", "additionalNotes"],
    pet: ["petName", "petType", "breed", "ageOrDateOfBirth", "gender", "ownerName", "ownerContactNumber", "secondaryContactNumber", "medicalConditions", "allergies", "vaccinationInformation", "additionalNotes"],
    vehicle: ["vehicleType", "vehicleRegistrationNumber", "vehicleBrand", "vehicleModel", "vehicleColor", "ownerName", "emergencyContactNumber", "preferredContactMethod", "additionalNotes"],
    luggage: ["ownerName", "contactNumber", "secondaryContactNumber", "emailAddress", "luggageType", "luggageColor", "luggageBrand", "identificationDetails", "additionalNotes"]
};

const shippingFields = ["fullName", "phone", "alternatePhone", "addressLine1", "addressLine2", "city", "state", "country", "postalCode"];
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
        const [user, shippingAddress, subscription, shipment] = await Promise.all([
            User.findById(req.user.id).select("name email"),
            tag.shippingAddressId ? ShippingAddress.findOne({ _id: tag.shippingAddressId, userId: req.user.id }) : order.shippingAddressId ? ShippingAddress.findOne({ _id: order.shippingAddressId, userId: req.user.id }) : null,
            Subscription.findOne({ orderId: order._id, userId: req.user.id }).sort({ createdAt: -1 }),
            Shipment.findOne({ orderId: order._id, userId: req.user.id }).select("courierName trackingNumber trackingUrl shipmentStatus shippedAt deliveredAt")
        ]);
        const tagData = tag.toObject();
        tagData.qrCodeImage = await QRCode.toDataURL(tag.qrCodeUrl, { errorCorrectionLevel: "M", margin: 2, width: 220 });
        return res.status(200).json({ success: true, data: {
            user, tag: tagData, type, typeName: tagTypes[type].name,
            order: { id: order._id, orderNumber: order.orderNumber, orderStatus: order.orderStatus, paymentStatus: order.paymentStatus, shippingStatus: order.shippingStatus, shipment },
            shippingAddress,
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
        for (const field of profileFields[type]) {
            const value = typeof profile[field] === "string" ? profile[field].trim() : "";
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
        if (type === "vehicle" && !["call", "sms", "whatsapp", "email"].includes(tag.preferredContactMethod)) tag.preferredContactMethod = "call";

        const shippingInput = req.body?.shipping || {};
        const shipping = Object.fromEntries(shippingFields.map((field) => [field, String(shippingInput[field] || "").trim()]));
        const hasShipping = shippingFields.filter((field) => field !== "country").some((field) => shipping[field]);
        const missingShipping = requiredShipping.some((field) => !shipping[field]);
        if (hasShipping && missingShipping) return res.status(400).json({ success: false, message: "Complete the required delivery address fields before saving." });
        if (hasShipping && order.shippingStatus !== "pending") return res.status(409).json({ success: false, message: "Delivery details are locked after placing the tag order." });
        let shippingAddress = null;
        if (hasShipping) {
            if (tag.shippingAddressId) shippingAddress = await ShippingAddress.findOneAndUpdate({ _id: tag.shippingAddressId, userId: req.user.id }, { $set: shipping }, { new: true, runValidators: true });
            if (!shippingAddress && order.shippingAddressId) shippingAddress = await ShippingAddress.findOneAndUpdate({ _id: order.shippingAddressId, userId: req.user.id }, { $set: shipping }, { new: true, runValidators: true });
            if (!shippingAddress) shippingAddress = await ShippingAddress.create({ ...shipping, userId: req.user.id, isDefault: true });
            tag.shippingAddressId = shippingAddress._id;
            order.shippingAddressId = shippingAddress._id;
            await order.save();
        } else if (tag.shippingAddressId) shippingAddress = await ShippingAddress.findOne({ _id: tag.shippingAddressId, userId: req.user.id });

        tag.status = profileIsReady(tag, type) ? "active" : "pending";
        await tag.save();
        return res.status(200).json({ success: true, message: "Safety tag profile saved.", data: { tag, shippingAddress, profileReady: profileIsReady(tag, type) } });
    } catch (error) { next(error); }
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

export async function placeSafetyTagOrder(req, res, next) {
    try {
        const type = getTagType(req, res);
        if (!type) return;
        const { order, tag } = await getTagAndOrder(req.user.id, type);
        if (!order) return res.status(403).json({ success: false, message: `An active ${tagTypes[type].name} subscription is required.` });
        if (order.shippingStatus !== "pending" || ["processing", "completed"].includes(order.orderStatus)) return res.status(200).json({ success: true, message: "This safety tag order has already been placed.", data: { orderNumber: order.orderNumber, shippingStatus: order.shippingStatus } });
        if (!profileIsReady(tag, type)) return res.status(400).json({ success: false, message: "Fill in the required safety tag name and contact details first." });
        const shippingAddress = tag.shippingAddressId ? await ShippingAddress.findOne({ _id: tag.shippingAddressId, userId: req.user.id }) : order.shippingAddressId ? await ShippingAddress.findOne({ _id: order.shippingAddressId, userId: req.user.id }) : null;
        if (!shippingAddress || requiredShipping.some((field) => !shippingAddress[field])) return res.status(400).json({ success: false, message: "Complete and save your delivery details before placing the order." });
        order.orderStatus = "processing";
        order.shippingStatus = "processing";
        order.shippingSnapshot = { fullName: shippingAddress.fullName, phone: shippingAddress.phone, addressLine1: shippingAddress.addressLine1, addressLine2: shippingAddress.addressLine2, city: shippingAddress.city, state: shippingAddress.state, country: shippingAddress.country, postalCode: shippingAddress.postalCode };
        await order.save();
        return res.status(200).json({ success: true, message: "Your safety tag order has been placed.", data: { orderNumber: order.orderNumber, shippingStatus: order.shippingStatus } });
    } catch (error) { next(error); }
}

export async function getPublicSafetyTag(req, res, next) {
    try {
        const publicCode = String(req.params.publicCode || "").toLowerCase();
        if (!/^[a-f\d]{16}$/.test(publicCode)) return res.status(404).json({ success: false, message: "This safety tag is unavailable." });
        const tag = await SafetyTag.findOne({ publicCode, status: "active" }).lean();
        if (!tag) return res.status(404).json({ success: false, message: "This safety tag is unavailable." });
        const order = await getOwnedProductOrder(tag.userId, tag.productSlug);
        if (!order || !order._id.equals(tag.orderId)) return res.status(410).json({ success: true, data: { state: "subscription_ended", type: tag.tagType } });
        const { deviceType, browser } = getScanInfo(req);
        await SafetyTagScan.create({ tagId: tag._id, userId: tag.userId, productSlug: tag.productSlug, scanType: req.query.source === "nfc" ? "nfc" : "qr", sessionId: String(req.query.sessionId || "").slice(0, 100), deviceType, browser });
        return res.status(200).json({ success: true, data: { state: "active", type: tag.tagType, typeName: tagTypes[tag.tagType].name, source: req.query.source === "nfc" ? "nfc" : "qr", tagCode: tag.tagCode, profilePhoto: tag.profilePhoto, profile: Object.fromEntries([...profileFields[tag.tagType], "profilePhoto"].map((field) => [field, tag[field]])) } });
    } catch (error) { next(error); }
}
