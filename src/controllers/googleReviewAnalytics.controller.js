import Feedback from "../models/feedback.model.js";
import Order from "../models/order.model.js";
import Payment from "../models/payment.model.js";
import Plan from "../models/plan.model.js";
import Package from "../models/package.model.js";
import ReviewCard from "../models/reviewCard.model.js";
import ScanLog from "../models/scanLogs.model.js";
import Subscription from "../models/subscription.model.js";
import { getOwnedGoogleReviewOrder, getOwnedProductOrder } from "./googleReviewDashboard.controller.js";

function getPeriod(periodName) {
    const now = new Date();
    const end = now;
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    let bucket = "day";
    let count = 7;
    if (periodName === "month") {
        start.setUTCDate(start.getUTCDate() - 29);
        count = 30;
    } else if (periodName === "year") {
        bucket = "month";
        start.setUTCDate(1);
        start.setUTCHours(0, 0, 0, 0);
        start.setUTCMonth(start.getUTCMonth() - 11);
        count = 12;
    } else {
        start.setUTCDate(start.getUTCDate() - 6);
    }
    return { now, start, end, bucket, count };
}

function createBuckets({ start, bucket, count }) {
    return Array.from({ length: count }, (_, index) => {
        const date = new Date(start);
        if (bucket === "month") date.setUTCMonth(start.getUTCMonth() + index);
        else date.setUTCDate(start.getUTCDate() + index);
        return date;
    });
}

function bucketKey(date, bucket) {
    const year = date.getUTCFullYear();
    const month = String(date.getUTCMonth() + 1).padStart(2, "0");
    if (bucket === "month") return `${year}-${month}`;
    return `${year}-${month}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function formatBucket(date, bucket) {
    return new Intl.DateTimeFormat("en-IN", bucket === "month"
        ? { month: "short", year: "2-digit", timeZone: "UTC" }
        : { day: "numeric", month: "short", timeZone: "UTC" }).format(date);
}

export async function getGoogleReviewInsights(req, res, next) {
    try {
        const periodName = ["week", "month", "year"].includes(req.query.period) ? req.query.period : "week";
        const order = await getOwnedGoogleReviewOrder(req.user.id);
        if (!order) return res.status(403).json({ success: false, message: "An active Google Review Card subscription is required." });
        const cardId = await ReviewCard.findOne({ orderId: order._id, userId: req.user.id }).select("_id");
        if (!cardId) return res.status(200).json({ success: true, data: { period: periodName, totals: { scans: 0, feedback: 0, starsReceived: 0, averageRating: 0, completionRate: 0 }, ratings: [1, 2, 3, 4, 5].map((rating) => ({ rating, count: 0 })), scansByType: { qr: 0, nfc: 0 }, chart: [] } });

        const range = getPeriod(periodName);
        const dateFormat = range.bucket === "month" ? "%Y-%m" : "%Y-%m-%d";
        const [scanGroups, feedbackGroups, feedbackSummary, ratings] = await Promise.all([
            ScanLog.aggregate([
                { $match: { cardId: cardId._id, scannedAt: { $gte: range.start, $lte: range.end } } },
                { $group: { _id: { period: { $dateToString: { format: dateFormat, date: "$scannedAt", timezone: "UTC" } }, type: "$scanType" }, count: { $sum: 1 } } }
            ]),
            Feedback.aggregate([
                { $match: { cardId: cardId._id, createdAt: { $gte: range.start, $lte: range.end }, submissionStatus: "submitted" } },
                { $group: { _id: { $dateToString: { format: dateFormat, date: "$createdAt", timezone: "UTC" } }, count: { $sum: 1 } } }
            ]),
            Feedback.aggregate([
                { $match: { cardId: cardId._id, createdAt: { $gte: range.start, $lte: range.end }, submissionStatus: "submitted" } },
                { $group: { _id: null, count: { $sum: 1 }, stars: { $sum: "$rating" }, average: { $avg: "$rating" } } }
            ]),
            Feedback.aggregate([
                { $match: { cardId: cardId._id, createdAt: { $gte: range.start, $lte: range.end }, submissionStatus: "submitted" } },
                { $group: { _id: "$rating", count: { $sum: 1 } } }
            ])
        ]);

        const scanBuckets = new Map();
        let totalScans = 0;
        const scansByType = { qr: 0, nfc: 0 };
        for (const row of scanGroups) {
            const { period, type } = row._id;
            const counts = scanBuckets.get(period) || { qr: 0, nfc: 0 };
            counts[type] = row.count;
            scanBuckets.set(period, counts);
            scansByType[type] += row.count;
            totalScans += row.count;
        }
        const feedbackBuckets = new Map(feedbackGroups.map((row) => [row._id, row.count]));
        const chart = createBuckets(range).map((date) => {
            const key = bucketKey(date, range.bucket);
            const scans = scanBuckets.get(key) || { qr: 0, nfc: 0 };
            return { key, label: formatBucket(date, range.bucket), scans: scans.qr + scans.nfc, feedback: feedbackBuckets.get(key) || 0 };
        });
        const summary = feedbackSummary[0] || { count: 0, stars: 0, average: 0 };
        const ratingCounts = new Map(ratings.map((row) => [row._id, row.count]));

        return res.status(200).json({
            success: true,
            data: {
                period: periodName,
                totals: {
                    scans: totalScans,
                    feedback: summary.count,
                    starsReceived: summary.stars,
                    averageRating: Number((summary.average || 0).toFixed(1)),
                    completionRate: totalScans ? Math.round((summary.count / totalScans) * 100) : 0
                },
                ratings: [1, 2, 3, 4, 5].map((rating) => ({ rating, count: ratingCounts.get(rating) || 0 })),
                scansByType,
                chart
            }
        });
    } catch (error) {
        next(error);
    }
}

export async function getProductPlanHistory(req, res, next) {
    try {
        const productSlug = req.params.productSlug || "google-review-card";
        const currentOrder = await getOwnedProductOrder(req.user.id, productSlug);
        if (!currentOrder) return res.status(403).json({ success: false, message: "An active card subscription is required." });
        const product = await Package.findOne({ slug: productSlug }).select("_id name");
        const orders = await Order.find({ userId: req.user.id, packageId: product._id }).select("_id orderNumber planId createdAt").sort({ createdAt: -1 });
        const orderIds = orders.map((order) => order._id);
        const [plan, subscriptions, payments, currentSubscription] = await Promise.all([
            Plan.findById(currentOrder.planId).lean(),
            Subscription.find({ userId: req.user.id, orderId: { $in: orderIds } }).populate("planId", "planName recurringPrice billingInterval").sort({ createdAt: -1 }).lean(),
            Payment.find({ userId: req.user.id, orderId: { $in: orderIds } }).sort({ createdAt: -1 }).lean(),
            Subscription.findOne({ userId: req.user.id, orderId: currentOrder._id }).sort({ createdAt: -1 }).lean()
        ]);
        const orderById = new Map(orders.map((order) => [order._id.toString(), order]));
        return res.status(200).json({
            success: true,
            data: {
                productName: product.name,
                currentPlan: plan ? {
                    name: plan.planName,
                    price: plan.recurringPrice,
                    currency: "INR",
                    billingInterval: plan.billingInterval,
                    features: plan.features,
                    dashboardAccess: plan.dashboardAccess
                } : null,
                currentSubscription: currentSubscription ? {
                    status: currentSubscription.status,
                    cancelAtPeriodEnd: currentSubscription.cancelAtPeriodEnd,
                    currentPeriodEnd: currentSubscription.currentPeriodEnd,
                    nextBillingDate: currentSubscription.nextBillingDate
                } : null,
                subscriptionHistory: subscriptions.map((subscription) => ({
                    id: subscription._id,
                    orderNumber: orderById.get(subscription.orderId.toString())?.orderNumber || "—",
                    planName: subscription.planId?.planName || `${product.name} Monthly`,
                    amount: subscription.planId?.recurringPrice || 0,
                    interval: subscription.planId?.billingInterval || "monthly",
                    status: subscription.status,
                    gatewaySubscriptionId: subscription.gatewaySubscriptionId,
                    startDate: subscription.startDate,
                    nextBillingDate: subscription.nextBillingDate,
                    createdAt: subscription.createdAt
                })),
                paymentHistory: payments.map((payment) => ({
                    id: payment._id,
                    orderNumber: orderById.get(payment.orderId.toString())?.orderNumber || "—",
                    transactionId: payment.transactionId,
                    amount: payment.amount,
                    currency: payment.currency,
                    method: payment.paymentMethod,
                    status: payment.status,
                    paidAt: payment.paidAt,
                    createdAt: payment.createdAt
                }))
            }
        });
    } catch (error) {
        next(error);
    }
}

export function getGoogleReviewPlanHistory(req, res, next) {
    req.params.productSlug = "google-review-card";
    return getProductPlanHistory(req, res, next);
}
