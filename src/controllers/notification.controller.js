import NotificationState from "../models/notificationState.model.js";
import DigitalProfileScan from "../models/digitalProfileScan.model.js";
import DigitalProfileEvent from "../models/digitalProfileEvent.model.js";
import DigitalProfileLead from "../models/digitalProfileLead.model.js";
import SafetyTagScan from "../models/safetyTagScan.model.js";
import SafetyTagAlert from "../models/safetyTagAlert.model.js";
import SocialProfileClick from "../models/socialProfileClick.model.js";
import Business from "../models/business.model.js";
import Feedback from "../models/feedback.model.js";
import ScanLog from "../models/scanLogs.model.js";
import User from "../models/user.model.js";
import ContactLead from "../models/contactLead.model.js";
import Payment from "../models/payment.model.js";
import Order from "../models/order.model.js";
import NewsletterSubscriber from "../models/newsletterSubscriber.model.js";
import ChatConversation from "../models/chatConversation.model.js";
import ChatMessage from "../models/chatMessage.model.js";
import ProfileBooking from "../models/profileBooking.model.js";

const MAX_READ_IDS = 500;
const PER_SOURCE_LIMIT = 15;
const MAX_TOTAL_LIMIT = 80;

const SAFETY_TAG_LABELS = {
    "family-safety-tag": "Family Safety Tag",
    "pet-safety-tag": "Pet Safety Tag",
    "vehicle-safety-tag": "Vehicle Safety Tag",
    "luggage-safety-tag": "Luggage Safety Tag"
};

function safeStr(value, fallback = "") {
    try {
        const text = String(value ?? "").trim();
        return text || fallback;
    } catch {
        return fallback;
    }
}

function formatAmount(amount, currency = "INR") {
    const num = Number(amount) || 0;
    try {
        return new Intl.NumberFormat("en-IN", {
            style: "currency",
            currency: currency || "INR",
            maximumFractionDigits: 0
        }).format(num);
    } catch {
        return `₹${num}`;
    }
}

function computeIsRead(id, createdAt, state) {
    if (!state) return false;
    if (state.unreadSet.has(id)) return false;
    if (state.readSet.has(id)) return true;
    if (state.readAllAt && createdAt && new Date(createdAt).getTime() <= state.readAllAt.getTime()) {
        return true;
    }
    return false;
}

async function buildAdminEvents() {
    const events = [];

    const [users, leads, payments, orders, subscribers, feedbacks, chatMessages] = await Promise.all([
        User.find({})
            .select("_id name email role createdAt")
            .sort({ createdAt: -1 })
            .limit(PER_SOURCE_LIMIT)
            .catch(() => []),
        ContactLead.find({})
            .select("_id name email message createdAt")
            .sort({ createdAt: -1 })
            .limit(PER_SOURCE_LIMIT)
            .catch(() => []),
        Payment.find({ status: { $in: ["success", "failed", "refunded"] } })
            .select("_id amount currency status paymentMethod createdAt")
            .sort({ createdAt: -1 })
            .limit(PER_SOURCE_LIMIT)
            .catch(() => []),
        Order.find({})
            .select("_id orderNumber totalAmount currency orderStatus paymentStatus createdAt")
            .sort({ createdAt: -1 })
            .limit(PER_SOURCE_LIMIT)
            .catch(() => []),
        NewsletterSubscriber.find({ isSubscribed: true })
            .select("_id email source createdAt")
            .sort({ createdAt: -1 })
            .limit(10)
            .lean()
            .catch(() => []),
        Feedback.find({})
            .select("_id rating feedback createdAt")
            .sort({ createdAt: -1 })
            .limit(10)
            .lean()
            .catch(() => []),
        ChatMessage.find({ senderRole: { $ne: "superadmin" }, isDeleted: { $ne: true } })
            .select("_id senderName senderRole text attachments createdAt")
            .sort({ createdAt: -1 })
            .limit(PER_SOURCE_LIMIT)
            .lean()
            .catch(() => [])
    ]);

    for (const msg of chatMessages) {
        const who = safeStr(msg.senderName, "User");
        const attCount = Array.isArray(msg.attachments) ? msg.attachments.length : 0;
        const preview = safeStr(msg.text) || (attCount > 0 ? `Sent ${attCount} attachment${attCount > 1 ? "s" : ""}` : "New message");
        events.push({
            id: `chat-msg:${msg._id}`,
            type: "message",
            title: "New chat message",
            message: `${who}: ${preview.slice(0, 80)}`,
            tone: "sky",
            createdAt: msg.createdAt
        });
    }

    for (const u of users) {
        const who = safeStr(u.name) || safeStr(u.email, "New user");
        events.push({
            id: `signup:${u._id}`,
            type: "signup",
            title: "New user signup",
            message: `${who} created a Blinq account`,
            tone: "sky",
            createdAt: u.createdAt
        });
    }

    for (const lead of leads) {
        const who = safeStr(lead.name, "Visitor");
        const snippet = safeStr(lead.message).slice(0, 72);
        events.push({
            id: `contact-lead:${lead._id}`,
            type: "lead",
            title: "New contact lead",
            message: snippet ? `${who}: ${snippet}` : `Enquiry received from ${who}`,
            tone: "butter",
            createdAt: lead.createdAt
        });
    }

    for (const pay of payments) {
        const amountLabel = formatAmount(pay.amount, pay.currency);
        const isSuccess = pay.status === "success";
        events.push({
            id: `payment:${pay._id}`,
            type: "payment",
            title: isSuccess ? "Payment received" : `Payment ${pay.status}`,
            message: `${amountLabel}${pay.paymentMethod ? ` via ${pay.paymentMethod}` : ""}`,
            tone: isSuccess ? "mint" : "peach",
            createdAt: pay.createdAt
        });
    }

    for (const ord of orders) {
        const amountLabel = formatAmount(ord.totalAmount, ord.currency);
        events.push({
            id: `order:${ord._id}`,
            type: "order",
            title: `New order #${safeStr(ord.orderNumber, String(ord._id).slice(-6))}`,
            message: `${amountLabel} · ${safeStr(ord.orderStatus || ord.paymentStatus, "placed")}`,
            tone: "violet",
            createdAt: ord.createdAt
        });
    }

    for (const sub of subscribers) {
        events.push({
            id: `newsletter:${sub._id}`,
            type: "newsletter",
            title: "New newsletter subscriber",
            message: safeStr(sub.email, "Someone subscribed to updates"),
            tone: "butter",
            createdAt: sub.createdAt
        });
    }

    for (const fb of feedbacks) {
        const text = safeStr(fb.feedback).slice(0, 64);
        events.push({
            id: `feedback:${fb._id}`,
            type: "review",
            title: `New ${fb.rating}-star review`,
            message: text || `Customer left a ${fb.rating}/5 rating`,
            tone: fb.rating >= 4 ? "mint" : "peach",
            createdAt: fb.createdAt
        });
    }

    return events;
}

async function buildUserEvents(userId) {
    const events = [];

    const businesses = await Business.find({ userId })
        .select("_id businessName")
        .lean()
        .catch(() => []);
    const businessIds = businesses.map((b) => b._id);
    const businessNameById = new Map(businesses.map((b) => [String(b._id), b.businessName]));

    const [
        profileScans,
        profileActions,
        profileLeads,
        safetyScans,
        socialClicks,
        reviewScans,
        feedbacks
    ] = await Promise.all([
        DigitalProfileScan.find({ userId })
            .select("_id source deviceType country city viewedAt createdAt")
            .sort({ viewedAt: -1 })
            .limit(PER_SOURCE_LIMIT)
            .lean()
            .catch(() => []),
        DigitalProfileEvent.find({
            userId,
            eventType: { $in: ["save", "vcard_download", "cta_click", "link_click"] }
        })
            .select("_id eventType eventKey country occurredAt createdAt")
            .sort({ occurredAt: -1 })
            .limit(PER_SOURCE_LIMIT)
            .lean()
            .catch(() => []),
        DigitalProfileLead.find({ userId })
            .select("_id name email message createdAt")
            .sort({ createdAt: -1 })
            .limit(PER_SOURCE_LIMIT)
            .catch(() => []),
        SafetyTagScan.find({ userId })
            .select("_id productSlug scanType deviceType scannedAt createdAt")
            .sort({ scannedAt: -1 })
            .limit(PER_SOURCE_LIMIT)
            .lean()
            .catch(() => []),
        SocialProfileClick.find({ userId })
            .select("_id platform deviceType clickedAt createdAt")
            .sort({ clickedAt: -1 })
            .limit(PER_SOURCE_LIMIT)
            .lean()
            .catch(() => []),
        businessIds.length
            ? ScanLog.find({ businessId: { $in: businessIds } })
                .select("_id businessId scanType deviceType city country scannedAt createdAt")
                .sort({ scannedAt: -1 })
                .limit(PER_SOURCE_LIMIT)
                .lean()
                .catch(() => [])
            : Promise.resolve([]),
        businessIds.length
            ? Feedback.find({ businessId: { $in: businessIds } })
                .select("_id businessId rating feedback createdAt")
                .sort({ createdAt: -1 })
                .limit(PER_SOURCE_LIMIT)
                .lean()
                .catch(() => [])
            : Promise.resolve([])
    ]);

    for (const scan of profileScans) {
        const src = String(scan.source || "link").toUpperCase();
        const where = [scan.city, scan.country]
            .filter((part) => part && part !== "Unknown")
            .join(", ");
        events.push({
            id: `dp-scan:${scan._id}`,
            type: scan.source === "nfc" ? "tap" : "scan",
            title:
                scan.source === "nfc"
                    ? "NFC card tapped"
                    : scan.source === "qr"
                        ? "Profile QR scanned"
                        : "Profile viewed",
            message: `${src} visit${where ? ` from ${where}` : scan.deviceType && scan.deviceType !== "unknown" ? ` on ${scan.deviceType}` : ""}`,
            tone: scan.source === "nfc" ? "mint" : "sky",
            createdAt: scan.viewedAt || scan.createdAt
        });
    }

    for (const act of profileActions) {
        const labelMap = {
            save: "Contact saved",
            vcard_download: "vCard downloaded",
            cta_click: "CTA button clicked",
            link_click: "Profile link tapped"
        };
        events.push({
            id: `dp-event:${act._id}`,
            type: "tap",
            title: labelMap[act.eventType] || "Profile interaction",
            message: safeStr(act.eventKey) || (act.country && act.country !== "Unknown" ? `From ${act.country}` : "Visitor engaged with your profile"),
            tone: "butter",
            createdAt: act.occurredAt || act.createdAt
        });
    }

    for (const lead of profileLeads) {
        const who = safeStr(lead.name, "Visitor");
        const snippet = safeStr(lead.message).slice(0, 72);
        events.push({
            id: `dp-lead:${lead._id}`,
            type: "lead",
            title: "New profile lead",
            message: snippet ? `${who}: ${snippet}` : `Enquiry from ${who}`,
            tone: "violet",
            createdAt: lead.createdAt
        });
    }

    for (const s of safetyScans) {
        const label = SAFETY_TAG_LABELS[s.productSlug] || "Safety Tag";
        events.push({
            id: `safety-scan:${s._id}`,
            type: s.scanType === "nfc" ? "tap" : "scan",
            title: `${label} ${s.scanType === "nfc" ? "tapped" : "scanned"}`,
            message: `Opened via ${String(s.scanType || "qr").toUpperCase()}${s.deviceType && s.deviceType !== "unknown" ? ` on ${s.deviceType}` : ""}`,
            tone: "peach",
            createdAt: s.scannedAt || s.createdAt
        });
    }

    for (const click of socialClicks) {
        events.push({
            id: `social-click:${click._id}`,
            type: "tap",
            title: `${safeStr(click.platform, "Social")} link tapped`,
            message: `Visitor tapped your ${safeStr(click.platform, "social")} link`,
            tone: "sky",
            createdAt: click.clickedAt || click.createdAt
        });
    }

    for (const rs of reviewScans) {
        const bizName = businessNameById.get(String(rs.businessId)) || "Review card";
        const where = [rs.city, rs.country].filter(Boolean).join(", ");
        events.push({
            id: `review-scan:${rs._id}`,
            type: rs.scanType === "nfc" ? "tap" : "scan",
            title: `${bizName} ${rs.scanType === "nfc" ? "tapped" : "scanned"}`,
            message: `Google review ${String(rs.scanType || "qr").toUpperCase()} scan${where ? ` · ${where}` : ""}`,
            tone: "mint",
            createdAt: rs.scannedAt || rs.createdAt
        });
    }

    for (const fb of feedbacks) {
        const bizName = businessNameById.get(String(fb.businessId)) || "Your business";
        const text = safeStr(fb.feedback).slice(0, 68);
        events.push({
            id: `review-fb:${fb._id}`,
            type: "review",
            title: `New ${fb.rating}-star review`,
            message: text ? `${bizName}: ${text}` : `${bizName} received a ${fb.rating}/5 rating`,
            tone: fb.rating >= 4 ? "mint" : "butter",
            createdAt: fb.createdAt
        });
    }

    const myConversations = await ChatConversation.find({ participants: userId })
        .select("_id type")
        .lean()
        .catch(() => []);
    if (myConversations.length > 0) {
        const convIds = myConversations.map((c) => c._id);
        const incomingMessages = await ChatMessage.find({
            conversationId: { $in: convIds },
            senderId: { $ne: userId },
            isDeleted: { $ne: true }
        })
            .select("_id senderName senderRole text attachments createdAt")
            .sort({ createdAt: -1 })
            .limit(PER_SOURCE_LIMIT)
            .lean()
            .catch(() => []);
        for (const msg of incomingMessages) {
            const who = msg.senderRole === "superadmin" ? "Blinq Support" : safeStr(msg.senderName, "Team member");
            const attCount = Array.isArray(msg.attachments) ? msg.attachments.length : 0;
            const preview = safeStr(msg.text) || (attCount > 0 ? `Sent ${attCount} attachment${attCount > 1 ? "s" : ""}` : "New message");
            events.push({
                id: `chat-msg:${msg._id}`,
                type: "message",
                title: `New message from ${who}`,
                message: preview.slice(0, 80),
                tone: "sky",
                createdAt: msg.createdAt
            });
        }
    }

    const bookings = await ProfileBooking.find({ ownerUserId: userId })
        .select("_id visitorName date slot service status createdAt")
        .sort({ createdAt: -1 })
        .limit(PER_SOURCE_LIMIT)
        .lean()
        .catch(() => []);
    for (const bk of bookings) {
        events.push({
            id: `dp-booking:${bk._id}`,
            type: "lead",
            title: `New booking: ${safeStr(bk.visitorName, "Visitor")}`,
            message: `${bk.date} at ${bk.slot}${bk.service ? ` · ${safeStr(bk.service)}` : ""}`,
            tone: "mint",
            createdAt: bk.createdAt
        });
    }

    const safetyAlerts = await SafetyTagAlert.find({ ownerUserId: userId })
        .select("_id productSlug alertType senderName message approxLocation createdAt")
        .sort({ createdAt: -1 })
        .limit(PER_SOURCE_LIMIT)
        .lean()
        .catch(() => []);
    for (const sa of safetyAlerts) {
        const label = SAFETY_TAG_LABELS[sa.productSlug] || "Safety Tag";
        events.push({
            id: `safety-alert:${sa._id}`,
            type: "scan",
            title: sa.alertType === "location_ping" ? `Location ping · ${label}` : `Relay alert · ${label}`,
            message: `${safeStr(sa.senderName, "Finder")}: ${safeStr(sa.message || sa.approxLocation)}`.slice(0, 80),
            tone: "peach",
            createdAt: sa.createdAt
        });
    }

    return events;
}

export async function listNotifications(req, res, next) {
    try {
        const userId = req.user.id;
        const isAdmin = req.user.role === "superadmin";
        const filter = ["all", "unread", "read"].includes(req.query.filter) ? req.query.filter : "all";
        const parsedLimit = Number.parseInt(req.query.limit, 10);
        const limit = Number.isInteger(parsedLimit) && parsedLimit > 0
            ? Math.min(parsedLimit, MAX_TOTAL_LIMIT)
            : 40;

        const [rawEvents, stateDoc] = await Promise.all([
            isAdmin ? buildAdminEvents() : buildUserEvents(userId),
            NotificationState.findOne({ userId }).lean()
        ]);

        const state = {
            readSet: new Set(stateDoc?.readIds || []),
            unreadSet: new Set(stateDoc?.unreadIds || []),
            readAllAt: stateDoc?.readAllAt ? new Date(stateDoc.readAllAt) : null
        };

        const items = rawEvents
            .filter((item) => item?.id && item?.createdAt)
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
            .slice(0, MAX_TOTAL_LIMIT)
            .map((item) => ({
                ...item,
                read: computeIsRead(item.id, item.createdAt, state)
            }));

        const unreadCount = items.reduce((count, item) => count + (item.read ? 0 : 1), 0);
        const filtered =
            filter === "unread"
                ? items.filter((item) => !item.read)
                : filter === "read"
                    ? items.filter((item) => item.read)
                    : items;

        return res.status(200).json({
            success: true,
            data: {
                items: filtered.slice(0, limit),
                unreadCount,
                totalCount: items.length
            }
        });
    } catch (error) {
        return next(error);
    }
}

export async function setNotificationReadState(req, res, next) {
    try {
        const userId = req.user.id;
        const notificationId = safeStr(req.params.id);
        if (!notificationId || notificationId.length > 160 || !/^[a-z0-9-]+:[a-f0-9]+$/i.test(notificationId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid notification identifier."
            });
        }

        const markRead = req.body?.read !== false;
        const update = markRead
            ? {
                $addToSet: { readIds: notificationId },
                $pull: { unreadIds: notificationId }
            }
            : {
                $addToSet: { unreadIds: notificationId },
                $pull: { readIds: notificationId }
            };

        const state = await NotificationState.findOneAndUpdate(
            { userId },
            update,
            { upsert: true, new: true }
        );

        // Keep arrays bounded so state document never grows unboundedly.
        if (state.readIds.length > MAX_READ_IDS || state.unreadIds.length > MAX_READ_IDS) {
            state.readIds = state.readIds.slice(-MAX_READ_IDS);
            state.unreadIds = state.unreadIds.slice(-MAX_READ_IDS);
            await state.save();
        }

        return res.status(200).json({
            success: true,
            data: { id: notificationId, read: markRead }
        });
    } catch (error) {
        return next(error);
    }
}

export async function markAllNotificationsRead(req, res, next) {
    try {
        const userId = req.user.id;
        await NotificationState.findOneAndUpdate(
            { userId },
            {
                $set: {
                    readAllAt: new Date(),
                    unreadIds: [],
                    readIds: []
                }
            },
            { upsert: true, new: true }
        );

        return res.status(200).json({
            success: true,
            message: "All notifications marked as read."
        });
    } catch (error) {
        return next(error);
    }
}
