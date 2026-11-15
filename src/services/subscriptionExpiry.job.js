import Order from "../models/order.model.js";
import Subscription from "../models/subscription.model.js";

const INDIA_TIMEZONE_OFFSET_MS = 330 * 60 * 1000;

function millisecondsUntilNextIndiaMidnight() {
    const now = new Date();
    const indiaNow = new Date(now.getTime() + INDIA_TIMEZONE_OFFSET_MS);
    const nextMidnightAsIndiaUtc = Date.UTC(
        indiaNow.getUTCFullYear(),
        indiaNow.getUTCMonth(),
        indiaNow.getUTCDate() + 1,
        0, 0, 0, 0
    );
    return Math.max(1, nextMidnightAsIndiaUtc - INDIA_TIMEZONE_OFFSET_MS - now.getTime());
}

export async function expireEndedSubscriptions() {
    const now = new Date();
    const dueSubscriptions = await Subscription.find({
        status: { $in: ["active", "authenticated"] },
        cancelAtPeriodEnd: true,
        $or: [
            { currentPeriodEnd: { $ne: null, $lte: now } },
            { currentPeriodEnd: null, nextBillingDate: { $ne: null, $lte: now } }
        ]
    }).select("_id orderId currentPeriodEnd nextBillingDate").lean();
    if (!dueSubscriptions.length) return 0;

    const ids = dueSubscriptions.map((item) => item._id);
    const orderIds = dueSubscriptions.map((item) => item.orderId);
    await Subscription.updateMany(
        { _id: { $in: ids }, status: { $in: ["active", "authenticated"] }, cancelAtPeriodEnd: true },
        { $set: { status: "cancelled", cancelledAt: now, cancelAtPeriodEnd: false } }
    );
    const stillActiveOrderIds = await Subscription.distinct("orderId", {
        orderId: { $in: orderIds },
        status: { $in: ["authenticated", "active"] }
    });
    await Order.updateMany(
        { _id: { $in: orderIds, $nin: stillActiveOrderIds } },
        { $set: { dashboardAccess: false } }
    );
    console.info(`[subscription-expiry] Disabled card access for ${dueSubscriptions.length} ended subscription(s).`);
    return dueSubscriptions.length;
}

export function startSubscriptionExpiryJob() {
    let timer;
    const scheduleNextRun = () => {
        timer = setTimeout(async () => {
            try {
                await expireEndedSubscriptions();
            } catch (error) {
                console.error("[subscription-expiry] Job failed:", error.message);
            } finally {
                scheduleNextRun();
            }
        }, millisecondsUntilNextIndiaMidnight());
        timer.unref?.();
    };
    scheduleNextRun();
    return () => clearTimeout(timer);
}
