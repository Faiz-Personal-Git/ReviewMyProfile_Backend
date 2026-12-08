import mongoose from "mongoose";
import Business from "../models/business.model.js";
import Feedback from "../models/feedback.model.js";
import Order from "../models/order.model.js";
import ReviewCard from "../models/reviewCard.model.js";
import ScanLog from "../models/scanLogs.model.js";
import Subscription from "../models/subscription.model.js";

function detectDevice(userAgent = "") {
    if (/ipad|tablet/i.test(userAgent)) return "tablet";
    if (/mobile|android|iphone|ipod/i.test(userAgent)) return "mobile";
    if (userAgent) return "desktop";
    return "unknown";
}

function detectBrowser(userAgent = "") {
    if (/edg\//i.test(userAgent)) return "Edge";
    if (/firefox\//i.test(userAgent)) return "Firefox";
    if (/chrome\//i.test(userAgent) && !/edg\//i.test(userAgent)) return "Chrome";
    if (/safari\//i.test(userAgent) && !/chrome\//i.test(userAgent)) return "Safari";
    return "Unknown";
}

async function findPublicCard(publicCode) {
    if (typeof publicCode !== "string" || !/^[a-z0-9.-]{3,50}$/i.test(publicCode)) return null;
    const key = publicCode.toLowerCase();
    const card = await ReviewCard.findOne({
        cardType: "google_review",
        $or: [
            { publicCode: key },
            { slug: key }
        ]
    });
    if (!card) return null;
    if (["inactive", "blocked", "lost", "replaced"].includes(card.status)) return null;
    const [business, order, subscription] = await Promise.all([
        Business.findOne({ _id: card.businessId, status: "active" }),
        Order.findById(card.orderId),
        Subscription.findOne({ orderId: card.orderId, userId: card.userId }).sort({ createdAt: -1 })
    ]);
    if (!business || !order || !subscription) return null;
    const ended = ["cancelled", "expired"].includes(subscription.status)
        || (subscription.cancelAtPeriodEnd && (subscription.currentPeriodEnd || subscription.nextBillingDate)?.getTime() <= Date.now());
    if (ended) return { state: "subscription_ended" };
    return ["authenticated", "active"].includes(subscription.status)
        ? { state: "active", card, business, order }
        : null;
}

export async function getPublicReviewForm(req, res, next) {
    try {
        const record = await findPublicCard(req.params.publicCode);
        if (record?.state === "subscription_ended") {
            return res.status(200).json({ success: true, data: { state: "subscription_ended" } });
        }
        if (!record) return res.status(404).json({ success: false, message: "This review card is unavailable." });

        const source = req.query.source === "nfc" ? "nfc" : "qr";
        const userAgent = req.get("user-agent") || "";
        const scan = await ScanLog.create({
            cardId: record.card._id,
            businessId: record.business._id,
            scanType: source,
            sessionId: String(req.query.sessionId || "").slice(0, 100),
            deviceType: detectDevice(userAgent),
            browser: detectBrowser(userAgent)
        });
        return res.status(200).json({
            success: true,
            data: {
                trackingId: scan._id,
                source,
                cardDesign: record.card.cardDesign || "classic",
                themeColor: record.card.themeColor || "#16834a",
                business: {
                    name: record.business.businessName,
                    category: record.business.businessCategory,
                    logo: record.business.logo
                }
            }
        });
    } catch (error) {
        next(error);
    }
}

export async function submitPublicFeedback(req, res, next) {
    try {
        const record = await findPublicCard(req.params.publicCode);
        if (record?.state === "subscription_ended") {
            return res.status(410).json({ success: false, code: "SUBSCRIPTION_ENDED", message: "This Google Review Card subscription has ended." });
        }
        if (!record) return res.status(404).json({ success: false, message: "This review card is unavailable." });

        const rating = Number(req.body?.rating);
        const feedbackText = typeof req.body?.feedback === "string" ? req.body.feedback.trim() : "";
        const trackingId = req.body?.trackingId;
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
            return res.status(400).json({ success: false, message: "Choose a rating from 1 to 5 stars." });
        }
        if (feedbackText.length < 3 || feedbackText.length > 2000) {
            return res.status(400).json({ success: false, message: "Write feedback between 3 and 2,000 characters." });
        }
        if (!mongoose.isValidObjectId(trackingId)) {
            return res.status(400).json({ success: false, message: "Feedback session expired. Please scan the card again." });
        }
        const scan = await ScanLog.findOne({ _id: trackingId, cardId: record.card._id });
        if (!scan) return res.status(400).json({ success: false, message: "Feedback session expired. Please scan the card again." });

        const feedback = await Feedback.create({
            businessId: record.business._id,
            cardId: record.card._id,
            orderId: record.order._id,
            rating,
            feedback: feedbackText,
            googleReviewUrl: record.business.googleReviewUrl,
            submissionStatus: "submitted",
            copyStatus: rating < 3 ? "pending" : req.body?.copyStatus === "success" ? "success" : "failed"
        });
        scan.feedbackSubmitted = true;
        scan.feedbackId = feedback._id;
        await scan.save();

        return res.status(201).json({
            success: true,
            message: "Thanks for sharing your feedback.",
            data: {
                feedbackId: feedback._id,
                businessName: record.business.businessName,
                googleReviewUrl: rating >= 3 ? record.business.googleReviewUrl : "",
                rating,
                feedback: feedback.feedback
            }
        });
    } catch (error) {
        next(error);
    }
}
