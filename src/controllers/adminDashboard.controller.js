import DigitalProfile from "../models/digitalProfile.model.js";
import DigitalProfileEvent from "../models/digitalProfileEvent.model.js";
import DigitalProfileScan from "../models/digitalProfileScan.model.js";
import Order from "../models/order.model.js";
import Product from "../models/product.model.js";
import Subscription from "../models/subscription.model.js";
import User from "../models/user.model.js";

export async function getAdminDashboard(req, res, next) {
    try {
        const requestedDays = Number(req.query?.days);
        const daysCount = [7, 14, 30].includes(requestedDays) ? requestedDays : 14;
        const since = new Date(Date.now() - (daysCount - 1) * 24 * 60 * 60 * 1000);
        const [
            allUsersForRoleFilter,
            businessCount,
            salesCount,
            activeSubscriptionCount,
            subscriptionCount,
            cardPurchases,
            recentScans,
            recentEvents,
            mostViewed,
            activeCities,
            salesByDay,
            viewsByDay,
            paidTotals
        ] = await Promise.all([
            User.find({}).select("name profilePhoto businessProfile accountType createdAt role").sort({ createdAt: -1 }),
            DigitalProfile.countDocuments({ productSlug: "business-profile", profileKind: "business", status: "active" }),
            Order.countDocuments({ paymentStatus: "paid", orderStatus: { $ne: "cancelled" }, renewalOfOrderId: null }),
            Subscription.countDocuments({ status: "active" }),
            Subscription.countDocuments({}),
            Order.aggregate([
                { $match: { billingType: "one_time", paymentStatus: "paid", orderStatus: { $ne: "cancelled" }, renewalOfOrderId: null } },
                { $set: { purchaseItems: { $cond: [{ $gt: [{ $size: { $ifNull: ["$lineItems", []] } }, 0] }, "$lineItems", [{ productId: "$productId", quantity: "$quantity" }]] } } },
                { $unwind: "$purchaseItems" },
                { $lookup: { from: Product.collection.name, localField: "purchaseItems.productId", foreignField: "_id", as: "product" } },
                { $unwind: "$product" },
                { $match: { "product.productType": { $in: ["business_card", "personal_card", "google_review_card"] } } },
                { $group: { _id: { orderId: "$_id", userId: "$userId" }, quantity: { $sum: "$purchaseItems.quantity" } } },
                { $group: { _id: null, buyers: { $addToSet: "$_id.userId" }, orders: { $sum: 1 }, cards: { $sum: "$quantity" } } },
                { $project: { _id: 0, buyers: { $size: "$buyers" }, orders: 1, cards: 1 } }
            ]),
            DigitalProfileScan.find().select("profileId userId source city viewedAt").sort({ viewedAt: -1 }).limit(8).populate("profileId", "slug productSlug data").populate("userId", "name profilePhoto businessProfile").lean(),
            DigitalProfileEvent.find().select("profileId userId eventType eventKey city occurredAt").sort({ occurredAt: -1 }).limit(8).populate("profileId", "slug productSlug data").populate("userId", "name profilePhoto businessProfile").lean(),
            DigitalProfileScan.aggregate([
                { $group: { _id: "$profileId", views: { $sum: 1 }, lastViewedAt: { $max: "$viewedAt" } } },
                { $sort: { views: -1, lastViewedAt: -1 } }, { $limit: 8 },
                { $lookup: { from: "digitalprofiles", localField: "_id", foreignField: "_id", as: "profile" } },
                { $unwind: "$profile" },
                { $lookup: { from: "users", localField: "profile.userId", foreignField: "_id", as: "owner" } },
                { $unwind: "$owner" },
                { $project: { _id: 0, slug: "$profile.slug", productSlug: "$profile.productSlug", data: "$profile.data", name: "$owner.name", views: 1, lastViewedAt: 1 } }
            ]),
            DigitalProfileScan.aggregate([
                { $match: { viewedAt: { $gte: since } } },
                { $set: { cityName: { $trim: { input: { $ifNull: ["$city", ""] } } } } },
                { $set: { cityKey: { $toLower: "$cityName" } } },
                { $group: { _id: { $cond: [{ $or: [{ $eq: ["$cityName", ""] }, { $eq: ["$cityKey", "unknown"] }] }, "Location unavailable", "$cityName"] }, views: { $sum: 1 } } },
                { $sort: { views: -1, _id: 1 } }, { $limit: 8 }
            ]),
            Order.aggregate([
                { $match: { paymentStatus: "paid", orderStatus: { $ne: "cancelled" }, renewalOfOrderId: null, createdAt: { $gte: since } } },
                { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "UTC" } }, count: { $sum: 1 }, amount: { $sum: "$totalAmount" } } },
                { $sort: { _id: 1 } }
            ]),
            DigitalProfileScan.aggregate([
                { $match: { viewedAt: { $gte: since } } },
                { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$viewedAt", timezone: "UTC" } }, count: { $sum: 1 } } },
                { $sort: { _id: 1 } }
            ]),
            Order.aggregate([
                { $match: { paymentStatus: "paid", orderStatus: { $ne: "cancelled" }, renewalOfOrderId: null } },
                { $group: { _id: null, revenue: { $sum: "$totalAmount" } } }
            ])
        ]);

        const regularUsers = allUsersForRoleFilter.filter((u) => u.role === "user");
        const userCount = regularUsers.length;
        const recentSignups = regularUsers.slice(0, 8).map((u) => u.toObject({ getters: true }));

        const profileImages = recentSignups.length
            ? await DigitalProfile.find({ userId: { $in: recentSignups.map((user) => user._id) } })
                .select("userId data companyId createdAt")
                .populate("companyId", "logo")
                .sort({ createdAt: -1 })
                .lean()
            : [];
        const profileImageByUser = new Map();
        profileImages.forEach((profile) => {
            const userId = String(profile.userId);
            if (!profileImageByUser.has(userId)) {
                const image = profile.data?.profilePhoto || profile.companyId?.logo || "";
                if (image) profileImageByUser.set(userId, image);
            }
        });

        const activity = [
            ...recentScans.map((scan) => ({
                id: `view-${scan._id}`, type: "profile_view", label: "Profile viewed",
                name: scan.profileId?.data?.displayName || scan.profileId?.data?.companyName || scan.userId?.name || "Profile",
                image: scan.profileId?.data?.profilePhoto || scan.userId?.profilePhoto || scan.userId?.businessProfile?.profilePhoto || "",
                profileSlug: scan.profileId?.slug || "", city: scan.city || "Unknown", at: scan.viewedAt
            })),
            ...recentEvents.map((event) => ({
                id: `event-${event._id}`, type: event.eventType, label: event.eventType.replaceAll("_", " "),
                name: event.profileId?.data?.displayName || event.profileId?.data?.companyName || event.userId?.name || "Profile",
                image: event.profileId?.data?.profilePhoto || event.userId?.profilePhoto || event.userId?.businessProfile?.profilePhoto || "",
                profileSlug: event.profileId?.slug || "", city: event.city || "Unknown", at: event.occurredAt
            }))
        ].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 12);

        const days = Array.from({ length: daysCount }, (_, index) => {
            const date = new Date(since);
            date.setUTCDate(date.getUTCDate() + index);
            return date.toISOString().slice(0, 10);
        });
        const salesMap = new Map(salesByDay.map((item) => [item._id, item]));
        const viewsMap = new Map(viewsByDay.map((item) => [item._id, item.count]));
        const chart = days.map((date) => ({ date, sales: salesMap.get(date)?.count || 0, revenue: salesMap.get(date)?.amount || 0, views: viewsMap.get(date) || 0 }));

        return res.status(200).json({ success: true, data: {
            summary: { users: userCount, businesses: businessCount, sales: salesCount, revenue: paidTotals[0]?.revenue || 0, activeSubscriptions: activeSubscriptionCount, subscriptions: subscriptionCount, cardBuyers: cardPurchases[0]?.buyers || 0, cardOrders: cardPurchases[0]?.orders || 0, cardsSold: cardPurchases[0]?.cards || 0 },
            recentSignups: recentSignups.map(({ _id, name, profilePhoto, businessProfile, accountType, createdAt }) => ({ id: _id, name, image: profilePhoto || businessProfile?.profilePhoto || profileImageByUser.get(String(_id)) || "", accountType, createdAt })),
            recentActivity: activity,
            mostViewed: mostViewed.map((item) => ({ ...item, name: item.data?.displayName || item.data?.companyName || item.name || "Profile" })),
            activeCities,
            chart,
            days: daysCount
        } });
    } catch (error) { next(error); }
}
