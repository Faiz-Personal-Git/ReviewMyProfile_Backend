import Feedback from "../models/feedback.model.js";
import ReviewCard from "../models/reviewCard.model.js";
import ScanLog from "../models/scanLogs.model.js";
import { getOwnedGoogleReviewOrder } from "./googleReviewDashboard.controller.js";

const emptyInsights = (period) => ({
    period,
    totals: { scans: 0, feedback: 0, starsReceived: 0, averageRating: 0, completionRate: 0, uniqueVisitors: 0, convertedScans: 0 },
    comparison: { scansPercent: 0, feedbackPercent: 0, averageRatingDelta: 0 },
    ratings: [1, 2, 3, 4, 5].map((rating) => ({ rating, count: 0 })),
    scansByType: { qr: 0, nfc: 0 },
    chart: [],
    devices: [],
    browsers: [],
    hourlyActivity: Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 })),
    weekdayActivity: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((day) => ({ day, count: 0 })),
    activityMatrix: [],
    recentFeedback: []
});

function getPeriod(periodName) {
    const end = new Date();
    const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()));
    let bucket = "day";
    let count = 7;
    if (periodName === "month") {
        start.setUTCDate(start.getUTCDate() - 29);
        count = 30;
    } else if (periodName === "year") {
        start.setUTCDate(1);
        start.setUTCMonth(start.getUTCMonth() - 11);
        bucket = "month";
        count = 12;
    } else {
        start.setUTCDate(start.getUTCDate() - 6);
    }
    const previousStart = new Date(start);
    if (bucket === "month") previousStart.setUTCMonth(previousStart.getUTCMonth() - 12);
    else previousStart.setUTCDate(previousStart.getUTCDate() - count);
    return { start, end, bucket, count, previousStart, previousEnd: new Date(start.getTime() - 1) };
}

function makeBuckets({ start, bucket, count }) {
    return Array.from({ length: count }, (_, index) => {
        const date = new Date(start);
        if (bucket === "month") date.setUTCMonth(date.getUTCMonth() + index);
        else date.setUTCDate(date.getUTCDate() + index);
        const key = bucket === "month"
            ? `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`
            : `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
        const label = new Intl.DateTimeFormat("en-IN", bucket === "month"
            ? { month: "short", year: "2-digit", timeZone: "UTC" }
            : { day: "numeric", month: "short", timeZone: "UTC" }).format(date);
        return { key, label };
    });
}

function changePercent(current, previous) {
    if (!previous) return current ? null : 0;
    return Number((((current - previous) / previous) * 100).toFixed(1));
}

const scanSummary = [
    { $group: {
        _id: null,
        count: { $sum: 1 },
        converted: { $sum: { $cond: ["$feedbackSubmitted", 1, 0] } },
        sessions: { $addToSet: { $cond: [{ $gt: [{ $strLenCP: { $ifNull: ["$sessionId", ""] } }, 0] }, "$sessionId", { $toString: "$_id" }] } }
    } },
    { $project: { count: 1, converted: 1, uniqueVisitors: { $size: "$sessions" } } }
];

const feedbackSummary = [{ $group: { _id: null, count: { $sum: 1 }, stars: { $sum: "$rating" }, average: { $avg: "$rating" } } }];

export async function getGoogleReviewInsights(req, res, next) {
    try {
        const period = ["week", "month", "year"].includes(req.query.period) ? req.query.period : "week";
        const order = await getOwnedGoogleReviewOrder(req.user.id);
        if (!order) return res.status(403).json({ success: false, message: "An active Google Review Card subscription is required." });
        const card = await ReviewCard.findOne({ orderId: order._id, userId: req.user.id }).select("_id");
        if (!card) return res.status(200).json({ success: true, data: emptyInsights(period) });

        const range = getPeriod(period);
        const dateFormat = range.bucket === "month" ? "%Y-%m" : "%Y-%m-%d";
        const scanMatch = { cardId: card._id, scannedAt: { $gte: range.start, $lte: range.end } };
        const feedbackMatch = { cardId: card._id, createdAt: { $gte: range.start, $lte: range.end }, submissionStatus: "submitted" };
        const oldScanMatch = { cardId: card._id, scannedAt: { $gte: range.previousStart, $lte: range.previousEnd } };
        const oldFeedbackMatch = { cardId: card._id, createdAt: { $gte: range.previousStart, $lte: range.previousEnd }, submissionStatus: "submitted" };

        const [scanGroups, feedbackGroups, ratingGroups, ratings, scans, oldScans, feedbackTotals, oldFeedback, devices, browsers, hours, weekdays, matrix, recentFeedback] = await Promise.all([
            ScanLog.aggregate([{ $match: scanMatch }, { $group: { _id: { period: { $dateToString: { format: dateFormat, date: "$scannedAt", timezone: "UTC" } }, type: "$scanType" }, count: { $sum: 1 } } }]),
            Feedback.aggregate([{ $match: feedbackMatch }, { $group: { _id: { $dateToString: { format: dateFormat, date: "$createdAt", timezone: "UTC" } }, count: { $sum: 1 } } }]),
            Feedback.aggregate([{ $match: feedbackMatch }, { $group: { _id: { period: { $dateToString: { format: dateFormat, date: "$createdAt", timezone: "UTC" } }, average: { $avg: "$rating" } } } }]),
            Feedback.aggregate([{ $match: feedbackMatch }, { $group: { _id: "$rating", count: { $sum: 1 } } }]),
            ScanLog.aggregate([{ $match: scanMatch }, ...scanSummary]),
            ScanLog.aggregate([{ $match: oldScanMatch }, ...scanSummary]),
            Feedback.aggregate([{ $match: feedbackMatch }, ...feedbackSummary]),
            Feedback.aggregate([{ $match: oldFeedbackMatch }, ...feedbackSummary]),
            ScanLog.aggregate([{ $match: scanMatch }, { $group: { _id: "$deviceType", count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
            ScanLog.aggregate([{ $match: scanMatch }, { $group: { _id: "$browser", count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 6 }]),
            ScanLog.aggregate([{ $match: scanMatch }, { $group: { _id: { $hour: { date: "$scannedAt", timezone: "Asia/Kolkata" } }, count: { $sum: 1 } } }]),
            ScanLog.aggregate([{ $match: scanMatch }, { $group: { _id: { $dayOfWeek: { date: "$scannedAt", timezone: "Asia/Kolkata" } }, count: { $sum: 1 } } }]),
            ScanLog.aggregate([{ $match: scanMatch }, { $group: { _id: { day: { $dayOfWeek: { date: "$scannedAt", timezone: "Asia/Kolkata" } }, hour: { $hour: { date: "$scannedAt", timezone: "Asia/Kolkata" } } }, count: { $sum: 1 } } }]),
            Feedback.find(feedbackMatch).select("rating feedback createdAt").sort({ createdAt: -1 }).limit(6).lean()
        ]);

        const scanBuckets = new Map();
        const scansByType = { qr: 0, nfc: 0 };
        for (const row of scanGroups) {
            const counts = scanBuckets.get(row._id.period) || { qr: 0, nfc: 0 };
            counts[row._id.type] = row.count;
            scanBuckets.set(row._id.period, counts);
            scansByType[row._id.type] += row.count;
        }
        const feedbackBuckets = new Map(feedbackGroups.map((row) => [row._id, row.count]));
        const ratingBuckets = new Map(ratingGroups.map((row) => [row._id.period, Number(row._id.average.toFixed(1))]));
        const chart = makeBuckets(range).map(({ key, label }) => {
            const bucketScans = scanBuckets.get(key) || { qr: 0, nfc: 0 };
            return { key, label, scans: bucketScans.qr + bucketScans.nfc, qrScans: bucketScans.qr, nfcScans: bucketScans.nfc, feedback: feedbackBuckets.get(key) || 0, averageRating: ratingBuckets.get(key) || 0 };
        });
        const currentScan = scans[0] || { count: 0, converted: 0, uniqueVisitors: 0 };
        const previousScan = oldScans[0] || { count: 0 };
        const currentFeedback = feedbackTotals[0] || { count: 0, stars: 0, average: 0 };
        const previousFeedback = oldFeedback[0] || { count: 0, average: 0 };
        const ratingCounts = new Map(ratings.map((row) => [row._id, row.count]));
        const deviceTotal = devices.reduce((sum, row) => sum + row.count, 0);
        const browserTotal = browsers.reduce((sum, row) => sum + row.count, 0);

        return res.status(200).json({
            success: true,
            data: {
                period,
                totals: {
                    scans: currentScan.count,
                    uniqueVisitors: currentScan.uniqueVisitors,
                    convertedScans: currentScan.converted,
                    feedback: currentFeedback.count,
                    starsReceived: currentFeedback.stars,
                    averageRating: Number((currentFeedback.average || 0).toFixed(1)),
                    completionRate: currentScan.count ? Math.round((currentScan.converted / currentScan.count) * 100) : 0
                },
                comparison: {
                    scansPercent: changePercent(currentScan.count, previousScan.count),
                    feedbackPercent: changePercent(currentFeedback.count, previousFeedback.count),
                    averageRatingDelta: previousFeedback.count
                        ? Number(((currentFeedback.average || 0) - (previousFeedback.average || 0)).toFixed(1))
                        : currentFeedback.count ? null : 0
                },
                ratings: [1, 2, 3, 4, 5].map((rating) => ({ rating, count: ratingCounts.get(rating) || 0 })),
                scansByType,
                chart,
                devices: devices.map((row) => ({ name: row._id || "unknown", count: row.count, percent: deviceTotal ? Math.round((row.count / deviceTotal) * 100) : 0 })),
                browsers: browsers.map((row) => ({ name: row._id || "Unknown", count: row.count, percent: browserTotal ? Math.round((row.count / browserTotal) * 100) : 0 })),
                hourlyActivity: Array.from({ length: 24 }, (_, hour) => ({ hour, count: hours.find((row) => row._id === hour)?.count || 0 })),
                weekdayActivity: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((day, index) => ({ day, count: weekdays.find((row) => row._id === index + 1)?.count || 0 })),
                activityMatrix: Array.from({ length: 7 }, (_, dayIndex) => ({ day: dayIndex + 1, hours: Array.from({ length: 24 }, (_, hour) => matrix.find((row) => row._id.day === dayIndex + 1 && row._id.hour === hour)?.count || 0) })),
                recentFeedback: recentFeedback.map((item) => ({ id: item._id, rating: item.rating, feedback: item.feedback, createdAt: item.createdAt }))
            }
        });
    } catch (error) {
        next(error);
    }
}

export async function listGoogleReviewFeedback(req, res, next) {
    try {
        const order = await getOwnedGoogleReviewOrder(req.user.id);
        if (!order) return res.status(403).json({ success: false, message: "An active Google Review Card subscription is required." });
        const card = await ReviewCard.findOne({ orderId: order._id, userId: req.user.id }).select("_id businessId");
        if (!card) {
            return res.status(200).json({
                success: true,
                data: {
                    summary: { total: 0, publishedCount: 0, needsModerationCount: 0, responseRate: 0, averageRating: 0 },
                    distribution: [5, 4, 3, 2, 1].map((rating) => ({ rating, count: 0 })),
                    reviews: [],
                },
            });
        }

        const reviews = await Feedback.find({ cardId: card._id })
            .select("rating feedback reviewerName moderationStatus ownerReply repliedAt copyStatus googleRedirectedAt submissionStatus createdAt")
            .sort({ createdAt: -1 })
            .lean();

        const normalized = reviews.map((r) => ({
            ...r,
            moderationStatus: r.moderationStatus || "published",
        }));

        const published = normalized.filter((r) => r.moderationStatus === "published");
        const needsModerationCount = normalized.filter((r) =>
            ["pending", "flagged"].includes(r.moderationStatus)
        ).length;
        const answeredCount = published.filter((r) => String(r.ownerReply || "").trim()).length;
        const averageRating = published.length
            ? Number((published.reduce((sum, r) => sum + Number(r.rating || 0), 0) / published.length).toFixed(1))
            : 0;
        const responseRate = published.length
            ? Math.round((answeredCount / published.length) * 100)
            : 0;

        const counts = new Map();
        for (const r of published) {
            counts.set(r.rating, (counts.get(r.rating) || 0) + 1);
        }
        const distribution = [5, 4, 3, 2, 1].map((rating) => ({
            rating,
            count: counts.get(rating) || 0,
        }));

        return res.status(200).json({
            success: true,
            data: {
                summary: {
                    total: normalized.length,
                    publishedCount: published.length,
                    needsModerationCount,
                    responseRate,
                    averageRating,
                },
                distribution,
                reviews: normalized,
            },
        });
    } catch (error) {
        next(error);
    }
}

export async function updateGoogleReviewFeedback(req, res, next) {
    try {
        const order = await getOwnedGoogleReviewOrder(req.user.id);
        if (!order) return res.status(403).json({ success: false, message: "An active Google Review Card subscription is required." });
        const card = await ReviewCard.findOne({ orderId: order._id, userId: req.user.id }).select("_id");
        if (!card) return res.status(404).json({ success: false, message: "Review card not found." });

        const item = await Feedback.findOne({ _id: req.params.id, cardId: card._id });
        if (!item) return res.status(404).json({ success: false, message: "Feedback entry not found." });

        const { moderationStatus, ownerReply } = req.body || {};
        if (moderationStatus !== undefined) {
            if (!["published", "pending", "flagged"].includes(moderationStatus)) {
                return res.status(400).json({ success: false, message: "Choose published, pending, or flagged." });
            }
            item.moderationStatus = moderationStatus;
        }
        if (ownerReply !== undefined) {
            const cleanReply = String(ownerReply || "").trim().slice(0, 1500);
            item.ownerReply = cleanReply;
            item.repliedAt = cleanReply ? new Date() : null;
        }
        await item.save();
        return res.status(200).json({ success: true, message: "Review updated.", data: item });
    } catch (error) {
        next(error);
    }
}

export async function createManualGoogleReviewFeedback(req, res, next) {
    try {
        const order = await getOwnedGoogleReviewOrder(req.user.id);
        if (!order) return res.status(403).json({ success: false, message: "An active Google Review Card subscription is required." });
        const card = await ReviewCard.findOne({ orderId: order._id, userId: req.user.id }).select("_id businessId googleReviewUrl");
        if (!card) return res.status(404).json({ success: false, message: "Complete your review card setup first." });

        const rating = Number(req.body?.rating);
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
            return res.status(400).json({ success: false, message: "Select a rating between 1 and 5." });
        }
        const feedbackText = String(req.body?.feedback || "").trim().slice(0, 2000);
        const reviewerName = String(req.body?.reviewerName || "").trim().slice(0, 120);
        const moderationStatus = ["published", "pending", "flagged"].includes(req.body?.moderationStatus)
            ? req.body.moderationStatus
            : "published";

        const created = await Feedback.create({
            businessId: card.businessId,
            cardId: card._id,
            orderId: order._id,
            rating,
            feedback: feedbackText,
            reviewerName,
            moderationStatus,
            googleReviewUrl: card.googleReviewUrl || "",
            submissionStatus: "submitted",
            copyStatus: "pending",
        });

        return res.status(201).json({ success: true, message: "Review added.", data: created });
    } catch (error) {
        next(error);
    }
}
