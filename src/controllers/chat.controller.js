import mongoose from "mongoose";
import ChatConversation from "../models/chatConversation.model.js";
import ChatMessage from "../models/chatMessage.model.js";
import User from "../models/user.model.js";
import CompanyProfile from "../models/companyProfile.model.js";
import Order from "../models/order.model.js";
import { emitToConversation, getIO, isUserOnline, hasOnlineAdmin } from "../services/chatSocket.service.js";
import {
    isImageExtension,
    removeChatAttachmentFile,
} from "../middlewares/chatAttachmentUpload.middleware.js";

const SUPPORT_KEY = "superadmin";
const MAX_TEXT_LENGTH = 2000;

export const isAdminRole = (role) => role === "superadmin";

export const unreadKeyForUser = (user) =>
    isAdminRole(user?.role) ? SUPPORT_KEY : String(user?._id || user?.id || "");

const getDisplaySenderRole = (user) => {
    if (isAdminRole(user.role)) return user.role;
    if (user.accountType === "business_owner") return "business_owner";
    if (user.accountType === "business_employee") return "business_employee";
    return "user";
};

function sanitizeUserSummary(u, companyMap = null, orderStatsMap = null) {
    if (!u) return null;
    const obj = typeof u.toObject === "function" ? u.toObject({ getters: true }) : u;
    const id = String(obj._id || u._id);
    const ownerId =
        obj.accountType === "business_owner"
            ? id
            : obj.parentBusinessOwnerId
              ? String(obj.parentBusinessOwnerId)
              : "";
    const company = companyMap?.get(ownerId) || null;
    const orderStats = orderStatsMap?.get(id) || { count: 0, totalSpent: 0 };

    return {
        _id: id,
        name: obj.name || "User",
        email: obj.email || "",
        phone: obj.phone ? `${obj.phoneCountryCode || "+91"} ${obj.phone}`.trim() : "",
        profilePhoto: obj.profilePhoto || "",
        role: obj.role || "user",
        accountType: obj.accountType || "standard",
        companyName: company?.companyName || "",
        ordersCount: orderStats.count,
        totalSpent: orderStats.totalSpent,
        online: isUserOnline(id),
        isActive: obj.isActive !== false,
    };
}

export async function loadUserForChat(userId) {
    if (!mongoose.isValidObjectId(userId)) return null;
    return User.findById(userId).select(
        "_id name email phone phoneCountryCode profilePhoto role accountType parentBusinessOwnerId isActive"
    );
}

export function canAccessConversation(user, conv) {
    if (!user || !conv) return false;
    const uid = String(user._id || user.id);
    if (conv.type === "support") {
        return isAdminRole(user.role) || String(conv.customerUserId) === uid;
    }
    if (conv.type === "company_team") {
        return (conv.participants || []).some((p) => String(p) === uid);
    }
    return false;
}

function formatMessage(msg) {
    return {
        _id: String(msg._id),
        conversationId: String(msg.conversationId),
        senderId: String(msg.senderId),
        senderName: msg.senderName || "User",
        senderRole: msg.senderRole || "user",
        text: msg.isDeleted ? "This message was deleted." : msg.text || "",
        attachments: msg.isDeleted ? [] : Array.isArray(msg.attachments) ? msg.attachments : [],
        isDeleted: Boolean(msg.isDeleted),
        replyTo: msg.replyTo?.messageId
            ? {
                  messageId: String(msg.replyTo.messageId),
                  senderName: msg.replyTo.senderName || "",
                  text: msg.replyTo.text || "",
              }
            : null,
        readBy: Array.isArray(msg.readBy) ? msg.readBy : [],
        createdAt: msg.createdAt,
    };
}

function readUnreadCount(conv, key) {
    if (!conv?.unreadCounts) return 0;
    if (typeof conv.unreadCounts.get === "function") {
        return Number(conv.unreadCounts.get(key) || 0);
    }
    return Number(conv.unreadCounts[key] || 0);
}

function setUnreadCount(conv, key, val) {
    if (!conv.unreadCounts || typeof conv.unreadCounts.set !== "function") {
        conv.unreadCounts = new Map(Object.entries(conv.unreadCounts || {}));
    }
    conv.unreadCounts.set(key, Math.max(0, Number(val || 0)));
    conv.markModified("unreadCounts");
}

function formatConversation(conv, viewer, peerMap, companyMap, orderStatsMap) {
    const uid = String(viewer._id || viewer.id);
    const viewerIsAdmin = isAdminRole(viewer.role);
    const unreadKey = viewerIsAdmin ? SUPPORT_KEY : uid;

    let peer = null;
    if (conv.type === "support") {
        if (viewerIsAdmin) {
            const cust = peerMap.get(String(conv.customerUserId));
            peer = sanitizeUserSummary(cust, companyMap, orderStatsMap);
        } else {
            peer = {
                _id: SUPPORT_KEY,
                name: "Blinq Support",
                email: "",
                phone: "",
                profilePhoto: "",
                role: "superadmin",
                accountType: "support",
                companyName: "Official Support Team",
                online: hasOnlineAdmin(),
                isActive: true,
            };
        }
    } else {
        const otherId = (conv.participants || [])
            .map((p) => String(p))
            .find((p) => p !== uid);
        const otherUser = otherId ? peerMap.get(otherId) : null;
        peer = sanitizeUserSummary(otherUser, companyMap, orderStatsMap);
    }

    return {
        _id: String(conv._id),
        type: conv.type,
        status: conv.status || "open",
        customerUserId: conv.customerUserId ? String(conv.customerUserId) : null,
        companyOwnerId: conv.companyOwnerId ? String(conv.companyOwnerId) : null,
        peer,
        lastMessageText: conv.lastMessageText || "",
        lastMessageAt: conv.lastMessageAt || conv.updatedAt,
        lastSenderId: conv.lastSenderId ? String(conv.lastSenderId) : null,
        unreadCount: readUnreadCount(conv, unreadKey),
        pinned: Array.isArray(conv.pinnedBy) && conv.pinnedBy.includes(uid),
        tags: viewerIsAdmin ? conv.tags || [] : [],
        adminNote: viewerIsAdmin ? conv.adminNote || "" : "",
        createdAt: conv.createdAt,
        updatedAt: conv.updatedAt,
    };
}

async function ensureSupportConversation(customerUserId) {
    let conv = await ChatConversation.findOne({
        type: "support",
        customerUserId,
    });
    if (!conv) {
        try {
            conv = await ChatConversation.create({
                type: "support",
                participants: [customerUserId],
                customerUserId,
                status: "open",
                lastMessageAt: new Date(),
            });
        } catch (err) {
            if (err?.code === 11000) {
                conv = await ChatConversation.findOne({
                    type: "support",
                    customerUserId,
                });
            } else {
                throw err;
            }
        }
    }
    return conv;
}

async function ensureCompanyTeamConversation(ownerId, employeeId) {
    const key = [String(ownerId), String(employeeId)].sort().join(":");
    let conv = await ChatConversation.findOne({
        type: "company_team",
        participantKey: key,
    });
    if (!conv) {
        try {
            conv = await ChatConversation.create({
                type: "company_team",
                participants: [ownerId, employeeId],
                companyOwnerId: ownerId,
                participantKey: key,
                status: "open",
                lastMessageAt: new Date(),
            });
        } catch (err) {
            if (err?.code === 11000) {
                conv = await ChatConversation.findOne({
                    type: "company_team",
                    participantKey: key,
                });
            } else {
                throw err;
            }
        }
    }
    return conv;
}

async function buildEnrichmentMaps(userIds, includeOrders = false) {
    const uniqueIds = [...new Set(userIds.filter((id) => mongoose.isValidObjectId(id)))];
    if (!uniqueIds.length) {
        return { peerMap: new Map(), companyMap: new Map(), orderStatsMap: new Map() };
    }

    const users = await User.find({ _id: { $in: uniqueIds } }).select(
        "_id name email phone phoneCountryCode profilePhoto role accountType parentBusinessOwnerId isActive"
    );
    const peerMap = new Map();
    const ownerIds = new Set();
    for (const u of users) {
        const id = String(u._id);
        peerMap.set(id, u);
        if (u.accountType === "business_owner") ownerIds.add(id);
        else if (u.parentBusinessOwnerId) ownerIds.add(String(u.parentBusinessOwnerId));
    }

    const [companies, ordersAgg] = await Promise.all([
        ownerIds.size
            ? CompanyProfile.find({ ownerUserId: { $in: [...ownerIds] } })
                  .select("ownerUserId companyName")
                  .lean()
            : [],
        includeOrders
            ? Order.aggregate([
                  { $match: { userId: { $in: uniqueIds.map((id) => new mongoose.Types.ObjectId(id)) }, orderStatus: { $ne: "cancelled" } } },
                  { $group: { _id: "$userId", count: { $sum: 1 }, totalSpent: { $sum: "$totalAmount" } } },
              ])
            : [],
    ]);

    const companyMap = new Map();
    for (const c of companies) {
        companyMap.set(String(c.ownerUserId), c);
    }

    const orderStatsMap = new Map();
    for (const row of ordersAgg) {
        orderStatsMap.set(String(row._id), {
            count: Number(row.count || 0),
            totalSpent: Number(row.totalSpent || 0),
        });
    }

    return { peerMap, companyMap, orderStatsMap };
}

export async function createMessageInternal({
    userId,
    conversationId,
    rawText,
    replyToId,
    attachments = [],
}) {
    const user = await loadUserForChat(userId);
    if (!user || !user.isActive) {
        return { ok: false, status: 401, message: "Authentication required." };
    }
    if (!mongoose.isValidObjectId(conversationId)) {
        return { ok: false, status: 400, message: "Invalid conversation ID." };
    }
    const safeAttachments = Array.isArray(attachments) ? attachments : [];
    const viewerIsAdmin = isAdminRole(user.role);
    if (safeAttachments.length > 0 && !viewerIsAdmin) {
        return {
            ok: false,
            status: 403,
            message: "Only Super Admin can send images or documents.",
        };
    }

    const text = String(rawText || "").trim();
    if (!text && safeAttachments.length === 0) {
        return { ok: false, status: 400, message: "Message cannot be empty." };
    }
    if (text.length > MAX_TEXT_LENGTH) {
        return { ok: false, status: 400, message: `Message cannot exceed ${MAX_TEXT_LENGTH} characters.` };
    }

    const conv = await ChatConversation.findById(conversationId);
    if (!conv || !canAccessConversation(user, conv)) {
        return { ok: false, status: 403, message: "You do not have access to this conversation." };
    }

    let replyTo = undefined;
    if (replyToId && mongoose.isValidObjectId(replyToId)) {
        const quoted = await ChatMessage.findOne({ _id: replyToId, conversationId: conv._id }).lean();
        if (quoted) {
            const quotedFallback = quoted.attachments?.length
                ? `Attachment (${quoted.attachments[0].name})`
                : "";
            replyTo = {
                messageId: quoted._id,
                senderName: quoted.senderName || "User",
                text: (quoted.isDeleted ? "Deleted message" : quoted.text || quotedFallback).slice(0, 200),
            };
        }
    }

    const senderReadKey = viewerIsAdmin ? SUPPORT_KEY : String(user._id);

    const message = await ChatMessage.create({
        conversationId: conv._id,
        senderId: user._id,
        senderName: viewerIsAdmin ? "Blinq Support" : user.name || "User",
        senderRole: getDisplaySenderRole(user),
        text,
        attachments: safeAttachments,
        ...(replyTo ? { replyTo } : {}),
        readBy: [senderReadKey],
    });

    const attachmentPreview =
        safeAttachments.length === 1
            ? safeAttachments[0].kind === "image"
                ? `Photo: ${safeAttachments[0].name}`
                : `Document: ${safeAttachments[0].name}`
            : safeAttachments.length > 1
              ? `${safeAttachments.length} attachments`
              : "";

    conv.lastMessageText = (text || attachmentPreview).slice(0, 220);
    conv.lastMessageAt = message.createdAt;
    conv.lastSenderId = user._id;
    // Reopen resolved support chat automatically when customer writes back
    if (conv.type === "support" && !viewerIsAdmin && conv.status === "resolved") {
        conv.status = "open";
    }

    // Increment unread count for recipient(s)
    if (conv.type === "support") {
        if (viewerIsAdmin) {
            const customerKey = String(conv.customerUserId);
            setUnreadCount(conv, customerKey, readUnreadCount(conv, customerKey) + 1);
            setUnreadCount(conv, SUPPORT_KEY, 0);
        } else {
            setUnreadCount(conv, SUPPORT_KEY, readUnreadCount(conv, SUPPORT_KEY) + 1);
            setUnreadCount(conv, String(user._id), 0);
        }
    } else {
        for (const p of conv.participants) {
            const pid = String(p);
            if (pid === String(user._id)) {
                setUnreadCount(conv, pid, 0);
            } else {
                setUnreadCount(conv, pid, readUnreadCount(conv, pid) + 1);
            }
        }
    }
    await conv.save();

    const formatted = formatMessage(message);
    emitToConversation(conv, "chat:message", {
        conversationId: String(conv._id),
        type: conv.type,
        status: conv.status,
        message: formatted,
        lastMessageText: conv.lastMessageText,
        lastMessageAt: conv.lastMessageAt,
        lastSenderId: String(user._id),
    });

    return { ok: true, message: formatted, conversationId: String(conv._id) };
}

export async function markConversationReadInternal({ userId, conversationId }) {
    const user = await loadUserForChat(userId);
    if (!user || !user.isActive) return { ok: false, status: 401, message: "Authentication required." };
    if (!mongoose.isValidObjectId(conversationId)) return { ok: false, status: 400, message: "Invalid conversation ID." };

    const conv = await ChatConversation.findById(conversationId);
    if (!conv || !canAccessConversation(user, conv)) {
        return { ok: false, status: 403, message: "Access denied." };
    }

    const readKey = isAdminRole(user.role) ? SUPPORT_KEY : String(user._id);
    const hadUnread = readUnreadCount(conv, readKey) > 0;
    if (hadUnread) {
        setUnreadCount(conv, readKey, 0);
        await conv.save();
    }

    await ChatMessage.updateMany(
        { conversationId: conv._id, readBy: { $ne: readKey } },
        { $addToSet: { readBy: readKey } }
    );

    emitToConversation(conv, "chat:read", {
        conversationId: String(conv._id),
        readBy: readKey,
    });

    return { ok: true, conversationId: String(conv._id) };
}

// ===== REST Controllers =====

export async function listConversations(req, res, next) {
    try {
        const user = await loadUserForChat(req.user.id);
        if (!user) return res.status(401).json({ success: false, message: "User not found." });

        const viewerIsAdmin = isAdminRole(user.role);
        let conversations = [];
        let contacts = [];

        if (viewerIsAdmin) {
            conversations = await ChatConversation.find({ type: "support" })
                .sort({ lastMessageAt: -1, updatedAt: -1 })
                .limit(200);

            const allUsersRaw = await User.find({
                _id: { $ne: user._id },
            })
                .select("_id name email phone phoneCountryCode profilePhoto role accountType parentBusinessOwnerId isActive")
                .sort({ name: 1 })
                .limit(1000);
            const allUsers = allUsersRaw.filter((u) => u.role !== "superadmin");

            const allOwnerIds = allUsers
                .map((u) => (u.accountType === "business_owner" ? String(u._id) : u.parentBusinessOwnerId ? String(u.parentBusinessOwnerId) : ""))
                .filter(Boolean);
            const comps = allOwnerIds.length
                ? await CompanyProfile.find({ ownerUserId: { $in: [...new Set(allOwnerIds)] } })
                      .select("ownerUserId companyName")
                      .lean()
                : [];
            const compMap = new Map(comps.map((c) => [String(c.ownerUserId), c]));

            contacts = allUsers.map((u) => sanitizeUserSummary(u, compMap));
        } else {
            // Ensure user always has a support thread ready
            await ensureSupportConversation(user._id);

            const query = {
                $or: [
                    { type: "support", customerUserId: user._id },
                    { type: "company_team", participants: user._id },
                ],
            };
            conversations = await ChatConversation.find(query).sort({
                lastMessageAt: -1,
                updatedAt: -1,
            });

            if (user.accountType === "business_owner") {
                const employees = await User.find({
                    parentBusinessOwnerId: user._id,
                    accountType: "business_employee",
                    isActive: true,
                })
                    .select("_id name email phone phoneCountryCode profilePhoto role accountType parentBusinessOwnerId isActive")
                    .sort({ name: 1 });
                contacts = employees.map((u) => sanitizeUserSummary(u));
            } else if (user.accountType === "business_employee" && user.parentBusinessOwnerId) {
                const owner = await User.findById(user.parentBusinessOwnerId).select(
                    "_id name email phone phoneCountryCode profilePhoto role accountType parentBusinessOwnerId isActive"
                );
                if (owner && owner.isActive) {
                    const comp = await CompanyProfile.findOne({ ownerUserId: owner._id })
                        .select("ownerUserId companyName")
                        .lean();
                    const compMap = comp ? new Map([[String(comp.ownerUserId), comp]]) : new Map();
                    contacts = [sanitizeUserSummary(owner, compMap)];
                }
            }
        }

        const peerIds = [];
        for (const c of conversations) {
            if (c.type === "support" && c.customerUserId) peerIds.push(String(c.customerUserId));
            else for (const p of c.participants || []) peerIds.push(String(p));
        }
        const { peerMap, companyMap, orderStatsMap } = await buildEnrichmentMaps(peerIds, viewerIsAdmin);

        const formatted = conversations.map((c) =>
            formatConversation(c, user, peerMap, companyMap, orderStatsMap)
        );
        // Pinned chats first, then newest activity
        formatted.sort((a, b) => {
            if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
            return new Date(b.lastMessageAt || 0).getTime() - new Date(a.lastMessageAt || 0).getTime();
        });

        const unreadTotal = formatted.reduce((sum, c) => sum + Number(c.unreadCount || 0), 0);

        return res.json({
            success: true,
            data: {
                conversations: formatted,
                contacts,
                unreadTotal,
                supportOnline: hasOnlineAdmin(),
            },
        });
    } catch (error) {
        return next(error);
    }
}

export async function getUnreadCount(req, res, next) {
    try {
        const user = await loadUserForChat(req.user.id);
        if (!user) return res.status(401).json({ success: false, message: "User not found." });

        const viewerIsAdmin = isAdminRole(user.role);
        const key = viewerIsAdmin ? SUPPORT_KEY : String(user._id);
        const query = viewerIsAdmin
            ? { type: "support" }
            : {
                  $or: [
                      { type: "support", customerUserId: user._id },
                      { type: "company_team", participants: user._id },
                  ],
              };

        const convs = await ChatConversation.find(query).select("unreadCounts").lean();
        const unreadCount = convs.reduce((sum, c) => {
            const val = c.unreadCounts ? Number(c.unreadCounts[key] || 0) : 0;
            return sum + val;
        }, 0);

        return res.json({ success: true, data: { unreadCount } });
    } catch (error) {
        return next(error);
    }
}

export async function startConversation(req, res, next) {
    try {
        const user = await loadUserForChat(req.user.id);
        if (!user) return res.status(401).json({ success: false, message: "User not found." });

        const type = req.body?.type === "company_team" ? "company_team" : "support";
        const targetUserId = String(req.body?.targetUserId || "").trim();
        let conv = null;

        if (type === "support") {
            if (isAdminRole(user.role)) {
                if (!mongoose.isValidObjectId(targetUserId)) {
                    return res.status(400).json({ success: false, message: "Select a valid user." });
                }
                const target = await loadUserForChat(targetUserId);
                if (!target) return res.status(404).json({ success: false, message: "User not found." });
                conv = await ensureSupportConversation(target._id);
            } else {
                conv = await ensureSupportConversation(user._id);
            }
        } else {
            // company_team
            if (user.accountType === "business_owner") {
                if (!mongoose.isValidObjectId(targetUserId)) {
                    return res.status(400).json({ success: false, message: "Select a valid team member." });
                }
                const member = await loadUserForChat(targetUserId);
                if (
                    !member ||
                    member.accountType !== "business_employee" ||
                    String(member.parentBusinessOwnerId) !== String(user._id)
                ) {
                    return res.status(403).json({
                        success: false,
                        message: "You can only chat with users in your company.",
                    });
                }
                conv = await ensureCompanyTeamConversation(user._id, member._id);
            } else if (user.accountType === "business_employee" && user.parentBusinessOwnerId) {
                const owner = await loadUserForChat(user.parentBusinessOwnerId);
                if (!owner || !owner.isActive) {
                    return res.status(404).json({ success: false, message: "Business owner not found." });
                }
                conv = await ensureCompanyTeamConversation(owner._id, user._id);
            } else {
                return res.status(403).json({
                    success: false,
                    message: "Team chat is only available for business accounts.",
                });
            }
        }

        const peerIds =
            conv.type === "support"
                ? [String(conv.customerUserId)]
                : (conv.participants || []).map((p) => String(p));
        const { peerMap, companyMap, orderStatsMap } = await buildEnrichmentMaps(
            peerIds,
            isAdminRole(user.role)
        );
        const formatted = formatConversation(conv, user, peerMap, companyMap, orderStatsMap);

        return res.status(200).json({ success: true, data: { conversation: formatted } });
    } catch (error) {
        return next(error);
    }
}

export async function listMessages(req, res, next) {
    try {
        const user = await loadUserForChat(req.user.id);
        if (!user) return res.status(401).json({ success: false, message: "User not found." });
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid conversation ID." });
        }

        const conv = await ChatConversation.findById(req.params.id);
        if (!conv || !canAccessConversation(user, conv)) {
            return res.status(403).json({ success: false, message: "Access denied." });
        }

        const limit = Math.min(Math.max(Number(req.query.limit || 40), 10), 100);
        const filter = { conversationId: conv._id };
        if (req.query.before && !Number.isNaN(new Date(req.query.before).getTime())) {
            filter.createdAt = { $lt: new Date(req.query.before) };
        }
        const q = String(req.query.q || "").trim();
        if (q) {
            const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            filter.text = { $regex: escaped, $options: "i" };
            filter.isDeleted = false;
        }

        const docs = await ChatMessage.find(filter)
            .sort({ createdAt: -1 })
            .limit(limit + 1)
            .lean();
        const hasMore = docs.length > limit;
        const slice = hasMore ? docs.slice(0, limit) : docs;
        slice.reverse();

        return res.json({
            success: true,
            data: {
                messages: slice.map(formatMessage),
                hasMore,
            },
        });
    } catch (error) {
        return next(error);
    }
}

export async function sendMessageRest(req, res, next) {
    try {
        const result = await createMessageInternal({
            userId: req.user.id,
            conversationId: req.params.id,
            rawText: req.body?.text,
            replyToId: req.body?.replyToId,
        });
        if (!result.ok) {
            return res.status(result.status || 400).json({ success: false, message: result.message });
        }
        return res.status(201).json({ success: true, data: { message: result.message } });
    } catch (error) {
        return next(error);
    }
}

export async function sendAttachmentsRest(req, res, next) {
    const files = Array.isArray(req.files) ? req.files : [];
    const cleanupUploaded = () => {
        for (const f of files) {
            removeChatAttachmentFile(`/uploads/chat/${f.filename}`);
        }
    };
    try {
        if (!isAdminRole(req.user.role)) {
            cleanupUploaded();
            return res.status(403).json({
                success: false,
                message: "Only Super Admin can send images or documents.",
            });
        }
        if (!files.length) {
            return res.status(400).json({
                success: false,
                message: "Attach at least one image or document.",
            });
        }

        const attachments = files.map((f) => ({
            url: `/uploads/chat/${f.filename}`,
            name: String(f.originalname || f.filename).slice(0, 180),
            mimeType: String(f.mimetype || ""),
            size: Number(f.size || 0),
            kind: isImageExtension(f.filename) ? "image" : "document",
        }));

        const result = await createMessageInternal({
            userId: req.user.id,
            conversationId: req.params.id,
            rawText: req.body?.text || "",
            replyToId: req.body?.replyToId || "",
            attachments,
        });

        if (!result.ok) {
            cleanupUploaded();
            return res.status(result.status || 400).json({
                success: false,
                message: result.message,
            });
        }

        return res.status(201).json({
            success: true,
            data: { message: result.message },
        });
    } catch (error) {
        cleanupUploaded();
        return next(error);
    }
}

export async function markReadRest(req, res, next) {
    try {
        const result = await markConversationReadInternal({
            userId: req.user.id,
            conversationId: req.params.id,
        });
        if (!result.ok) {
            return res.status(result.status || 400).json({ success: false, message: result.message });
        }
        return res.json({ success: true, message: "Marked as read." });
    } catch (error) {
        return next(error);
    }
}

export async function updateConversationMeta(req, res, next) {
    try {
        const user = await loadUserForChat(req.user.id);
        if (!user) return res.status(401).json({ success: false, message: "User not found." });
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid conversation ID." });
        }

        const conv = await ChatConversation.findById(req.params.id);
        if (!conv || !canAccessConversation(user, conv)) {
            return res.status(403).json({ success: false, message: "Access denied." });
        }

        const uid = String(user._id);
        const viewerIsAdmin = isAdminRole(user.role);

        if (typeof req.body?.pinned === "boolean") {
            const set = new Set(conv.pinnedBy || []);
            if (req.body.pinned) set.add(uid);
            else set.delete(uid);
            conv.pinnedBy = [...set];
        }

        if (viewerIsAdmin) {
            if (req.body?.status !== undefined) {
                if (!["open", "resolved"].includes(req.body.status)) {
                    return res.status(400).json({ success: false, message: "Invalid status." });
                }
                conv.status = req.body.status;
            }
            if (typeof req.body?.adminNote === "string") {
                conv.adminNote = req.body.adminNote.trim().slice(0, 2000);
            }
            if (Array.isArray(req.body?.tags)) {
                conv.tags = [...new Set(req.body.tags.map((t) => String(t || "").trim().slice(0, 24)).filter(Boolean))].slice(0, 6);
            }
        }

        await conv.save();

        if (req.body?.status !== undefined) {
            emitToConversation(conv, "chat:status", {
                conversationId: String(conv._id),
                status: conv.status,
            });
        }

        return res.json({
            success: true,
            message: "Conversation updated.",
            data: {
                _id: String(conv._id),
                status: conv.status,
                pinned: conv.pinnedBy.includes(uid),
                adminNote: viewerIsAdmin ? conv.adminNote : "",
                tags: viewerIsAdmin ? conv.tags : [],
            },
        });
    } catch (error) {
        return next(error);
    }
}

export async function deleteMessage(req, res, next) {
    try {
        const user = await loadUserForChat(req.user.id);
        if (!user) return res.status(401).json({ success: false, message: "User not found." });
        if (!mongoose.isValidObjectId(req.params.id) || !mongoose.isValidObjectId(req.params.messageId)) {
            return res.status(400).json({ success: false, message: "Invalid ID." });
        }

        const conv = await ChatConversation.findById(req.params.id);
        if (!conv || !canAccessConversation(user, conv)) {
            return res.status(403).json({ success: false, message: "Access denied." });
        }

        const msg = await ChatMessage.findOne({ _id: req.params.messageId, conversationId: conv._id });
        if (!msg) return res.status(404).json({ success: false, message: "Message not found." });

        const canDelete = isAdminRole(user.role) || String(msg.senderId) === String(user._id);
        if (!canDelete) {
            return res.status(403).json({ success: false, message: "You can only delete your own messages." });
        }

        for (const att of msg.attachments || []) {
            removeChatAttachmentFile(att.url);
        }
        msg.isDeleted = true;
        msg.text = "This message was deleted.";
        msg.attachments = [];
        await msg.save();

        if (String(conv.lastMessageText) && String(conv.lastMessageAt) === String(msg.createdAt)) {
            conv.lastMessageText = "This message was deleted.";
            await conv.save();
        }

        emitToConversation(conv, "chat:message-deleted", {
            conversationId: String(conv._id),
            messageId: String(msg._id),
        });

        return res.json({ success: true, message: "Message deleted." });
    } catch (error) {
        return next(error);
    }
}

export async function deleteConversation(req, res, next) {
    try {
        if (!isAdminRole(req.user.role)) {
            return res.status(403).json({ success: false, message: "Only admins can delete conversations." });
        }
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid conversation ID." });
        }

        const conv = await ChatConversation.findById(req.params.id);
        if (!conv) return res.status(404).json({ success: false, message: "Conversation not found." });

        const convMsgs = await ChatMessage.find({ conversationId: conv._id })
            .select("attachments")
            .lean();
        for (const m of convMsgs) {
            for (const att of m.attachments || []) {
                removeChatAttachmentFile(att.url);
            }
        }

        await Promise.all([
            ChatMessage.deleteMany({ conversationId: conv._id }),
            ChatConversation.deleteOne({ _id: conv._id }),
        ]);

        const io = getIO();
        if (io) {
            io.to("role:superadmin").emit("chat:conversation-deleted", {
                conversationId: String(conv._id),
            });
            if (conv.customerUserId) {
                io.to(`user:${conv.customerUserId}`).emit("chat:conversation-deleted", {
                    conversationId: String(conv._id),
                });
            }
        }

        return res.json({ success: true, message: "Conversation deleted." });
    } catch (error) {
        return next(error);
    }
}
