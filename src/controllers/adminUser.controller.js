import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import User from "../models/user.model.js";
import CompanyProfile from "../models/companyProfile.model.js";
import Order from "../models/order.model.js";
import CustomerSegment from "../models/customerSegment.model.js";
import NewsletterSubscriber from "../models/newsletterSubscriber.model.js";

const DEFAULT_SEGMENTS = [
    {
        name: "Frequent shoppers",
        matchMode: "all",
        status: "paused",
        rules: [{ field: "ordersCount", operator: "gt", value: 3 }],
    },
    {
        name: "High value",
        matchMode: "all",
        status: "active",
        rules: [{ field: "totalSpent", operator: "gt", value: 500 }],
    },
    {
        name: "VIP customers",
        matchMode: "all",
        status: "active",
        rules: [{ field: "segment", operator: "eq", value: "VIP" }],
    },
    {
        name: "Wholesale / Business accounts",
        matchMode: "all",
        status: "active",
        rules: [
            { field: "accountType", operator: "eq", value: "business_owner" },
            { field: "status", operator: "eq", value: "Active" },
        ],
    },
    {
        name: "At-risk customers",
        matchMode: "any",
        status: "active",
        rules: [
            { field: "segment", operator: "eq", value: "At risk" },
            { field: "status", operator: "eq", value: "Inactive" },
        ],
    },
];

let defaultSegmentsSeeded = false;

async function ensureDefaultSegments() {
    if (defaultSegmentsSeeded) return;
    defaultSegmentsSeeded = true;
    try {
        const count = await CustomerSegment.estimatedDocumentCount();
        if (count === 0) {
            await CustomerSegment.insertMany(DEFAULT_SEGMENTS);
        }
    } catch {
        defaultSegmentsSeeded = false;
    }
}

function formatLocation(loc) {
    if (!loc) return "";
    if (typeof loc === "string") return loc.trim();
    return [loc.city, loc.state, loc.country].filter(Boolean).join(", ").trim();
}

export async function buildAdminUsersData() {
    const [users, companies, orders, subscribers] = await Promise.all([
        User.find({}).select("+password").sort({ createdAt: -1 }),
        CompanyProfile.find({})
            .select("ownerUserId companyName slug location isActive")
            .lean(),
        Order.find({})
            .select("userId orderNumber totalAmount orderStatus paymentStatus shipment shippingSnapshot createdAt")
            .sort({ createdAt: -1 }),
        NewsletterSubscriber.find({})
            .select("email isSubscribed")
            .lean(),
    ]);

    const newsletterByEmail = new Map();
    for (const sub of subscribers) {
        const key = String(sub.email || "").trim().toLowerCase();
        if (!key) continue;
        newsletterByEmail.set(key, sub.isSubscribed !== false ? "Subscribed" : "Unsubscribed");
    }

    const companyByOwnerId = new Map();
    const companiesList = [];
    for (const c of companies) {
        const ownerId = String(c.ownerUserId);
        const entry = {
            _id: String(c._id),
            ownerUserId: ownerId,
            companyName: c.companyName || "",
            slug: c.slug || "",
            location: formatLocation(c.location),
            isActive: c.isActive !== false,
        };
        companyByOwnerId.set(ownerId, entry);
        companiesList.push(entry);
    }

    const ordersByUserId = new Map();
    for (const ord of orders) {
        const uid = ord.userId ? String(ord.userId) : "";
        if (!uid) continue;
        if (!ordersByUserId.has(uid)) ordersByUserId.set(uid, []);
        ordersByUserId.get(uid).push(ord);
    }

    const userDocs = users.map((u) => {
        const id = String(u._id);
        const obj = u.toObject({ getters: true });
        const userOrders = ordersByUserId.get(id) || [];
        const activeOrders = userOrders.filter((o) => o.orderStatus !== "cancelled");
        const totalSpent = activeOrders.reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);
        const ordersCount = userOrders.length;
        const aov = activeOrders.length ? totalSpent / activeOrders.length : 0;
        const latestOrder = userOrders[0] || null;
        const shipSnap = latestOrder?.shippingSnapshot || {};
        const city = String(shipSnap.city || "").trim();
        const country = String(shipSnap.country || "").trim();
        const orderLocation = formatLocation({
            city,
            state: shipSnap.state,
            country,
        });

        let company = null;
        if (u.accountType === "business_owner" || companyByOwnerId.has(id)) {
            company = companyByOwnerId.get(id) || null;
        } else if (u.parentBusinessOwnerId) {
            company = companyByOwnerId.get(String(u.parentBusinessOwnerId)) || null;
        }

        const manualSegment = String(u.manualSegment || "");
        let segment = "New";
        if (manualSegment) segment = manualSegment;
        else if (u.accountType === "business_owner") segment = "Business Owner";
        else if (u.accountType === "business_employee") segment = "Team Member";
        else if (u.role === "superadmin" || u.role === "admin") segment = "Admin";
        else if (totalSpent >= 5000 || ordersCount >= 3) segment = "VIP";
        else if (ordersCount >= 2) segment = "Returning";

        const phoneRaw = String(obj.phone || "").trim();
        const phoneCode = String(obj.phoneCountryCode || "+91").trim();
        const fullPhone = phoneRaw
            ? phoneRaw.startsWith("+")
                ? phoneRaw
                : `${phoneCode} ${phoneRaw}`
            : "";

        const normalizedEmail = String(obj.email || "").trim().toLowerCase();
        const marketingStatus =
            normalizedEmail && newsletterByEmail.has(normalizedEmail)
                ? newsletterByEmail.get(normalizedEmail)
                : "Not subscribed";

        return {
            _id: id,
            name: obj.name || "Unnamed User",
            email: obj.email || "",
            phone: fullPhone,
            profilePhoto: obj.profilePhoto || "",
            role: u.role || "user",
            accountType: u.accountType || "standard",
            parentBusinessOwnerId: u.parentBusinessOwnerId ? String(u.parentBusinessOwnerId) : null,
            isActive: u.isActive !== false,
            hasPassword: Boolean(u.password),
            twoFactorEnabled: u.twoFactorEnabled === true,
            createdAt: u.createdAt,
            manualSegment,
            segment,
            marketingStatus,
            company,
            city,
            country,
            ordersCount,
            activeOrdersCount: activeOrders.length,
            totalSpent,
            aov,
            location: orderLocation || company?.location || "",
            address: shipSnap.addressLine1 || "",
            lastOrder: latestOrder
                ? {
                      orderNumber: latestOrder.orderNumber || "",
                      status: latestOrder.shipment?.shipmentStatus || latestOrder.orderStatus || "pending",
                      totalAmount: Number(latestOrder.totalAmount || 0),
                      createdAt: latestOrder.createdAt,
                  }
                : null,
            orderHistory: userOrders.slice(0, 10).map((ord) => ({
                _id: String(ord._id),
                orderNumber: ord.orderNumber || "",
                totalAmount: Number(ord.totalAmount || 0),
                orderStatus: ord.orderStatus || "pending",
                shipmentStatus: ord.shipment?.shipmentStatus || ord.orderStatus || "pending",
                paymentStatus: ord.paymentStatus || "pending",
                createdAt: ord.createdAt,
            })),
        };
    });

    return {
        users: userDocs,
        companies: companiesList.sort((a, b) => a.companyName.localeCompare(b.companyName)),
    };
}

function evaluateRule(user, rule) {
    const field = rule?.field;
    const op = rule?.operator;
    const target = rule?.value;

    if (field === "ordersCount" || field === "totalSpent" || field === "aov") {
        const num = Number(user[field] || 0);
        const cmp = Number(target || 0);
        if (op === "gt") return num > cmp;
        if (op === "gte") return num >= cmp;
        if (op === "lt") return num < cmp;
        if (op === "lte") return num <= cmp;
        return num === cmp;
    }

    if (field === "lastOrderBefore") {
        if (!target) return false;
        const limit = new Date(target).getTime();
        if (Number.isNaN(limit)) return false;
        if (!user.lastOrder?.createdAt) return true;
        return new Date(user.lastOrder.createdAt).getTime() < limit;
    }

    const actual =
        field === "status"
            ? user.isActive
                ? "Active"
                : "Inactive"
            : field === "segment"
              ? user.segment || ""
              : field === "marketingStatus"
                ? user.marketingStatus || "Not subscribed"
                : field === "accountType"
                  ? user.accountType || ""
                  : field === "city"
                    ? user.city || user.location || ""
                    : field === "country"
                      ? user.country || user.location || ""
                      : "";

    const a = String(actual).trim().toLowerCase();
    const b = String(target ?? "").trim().toLowerCase();
    if (!b) return false;
    if (op === "contains") return a.includes(b);
    return a === b;
}

function matchesSegment(user, segment) {
    const rules = Array.isArray(segment.rules) ? segment.rules : [];
    if (!rules.length) return false;
    return segment.matchMode === "any"
        ? rules.some((rule) => evaluateRule(user, rule))
        : rules.every((rule) => evaluateRule(user, rule));
}

function sanitizeRules(rawRules) {
    if (!Array.isArray(rawRules)) return [];
    const allowedFields = [
        "ordersCount",
        "totalSpent",
        "aov",
        "lastOrderBefore",
        "city",
        "country",
        "segment",
        "marketingStatus",
        "status",
        "accountType",
    ];
    const allowedOps = ["gt", "gte", "lt", "lte", "eq", "contains", "before"];
    return rawRules
        .filter((r) => r && allowedFields.includes(r.field) && allowedOps.includes(r.operator))
        .slice(0, 15)
        .map((r) => ({
            field: r.field,
            operator: r.operator,
            value:
                ["ordersCount", "totalSpent", "aov"].includes(r.field)
                    ? Number(r.value || 0)
                    : String(r.value ?? "").trim().slice(0, 120),
        }));
}

export async function listAdminUsers(req, res, next) {
    try {
        const data = await buildAdminUsersData();
        return res.json({ success: true, data });
    } catch (error) {
        return next(error);
    }
}

export async function updateAdminUser(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid user ID." });
        }
        const user = await User.findById(req.params.id);
        if (!user) {
            return res.status(404).json({ success: false, message: "User not found." });
        }
        if (typeof req.body.isActive === "boolean") {
            if (String(user._id) === String(req.user?._id) && req.body.isActive === false) {
                return res.status(400).json({
                    success: false,
                    message: "You cannot deactivate your own admin account.",
                });
            }
            user.isActive = req.body.isActive;
        }
        if (typeof req.body.name === "string" && req.body.name.trim()) {
            user.name = req.body.name.trim().slice(0, 120);
        }
        if (req.body.manualSegment !== undefined) {
            const val = String(req.body.manualSegment || "");
            if (!["", "VIP", "Returning", "Wholesale", "At risk"].includes(val)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid segment tag.",
                });
            }
            user.manualSegment = val;
        }
        await user.save();
        return res.json({
            success: true,
            message:
                req.body.manualSegment !== undefined
                    ? req.body.manualSegment
                        ? `Marked as ${req.body.manualSegment}.`
                        : "Manual segment tag cleared."
                    : req.body.isActive === false
                      ? "User deactivated."
                      : "User updated.",
            data: {
                _id: String(user._id),
                name: user.name,
                isActive: user.isActive,
                manualSegment: user.manualSegment || "",
            },
        });
    } catch (error) {
        return next(error);
    }
}

export async function resetAdminUserPassword(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid user ID." });
        }
        const newPassword = String(req.body?.password || "");
        if (newPassword.length < 8 || newPassword.length > 128) {
            return res.status(400).json({
                success: false,
                message: "Password must be between 8 and 128 characters.",
            });
        }
        const user = await User.findById(req.params.id).select("+password");
        if (!user) {
            return res.status(404).json({ success: false, message: "User not found." });
        }
        user.password = await bcrypt.hash(newPassword, 12);
        user.passwordResetTokenHash = undefined;
        user.passwordResetExpiresAt = undefined;
        await user.save();
        return res.json({
            success: true,
            message: "Password updated securely.",
        });
    } catch (error) {
        return next(error);
    }
}

export async function resetAdminUserTwoFactor(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            return res.status(400).json({ success: false, message: "Invalid user ID." });
        }
        const user = await User.findById(req.params.id).select(
            "+twoFactorEnabled +twoFactorSecret +twoFactorPendingSecret +twoFactorPendingExpiresAt +twoFactorRecoveryCodeHashes +twoFactorLastUsedStep"
        );
        if (!user) {
            return res.status(404).json({ success: false, message: "User not found." });
        }
        user.twoFactorEnabled = false;
        user.twoFactorSecret = "";
        user.twoFactorPendingSecret = "";
        user.twoFactorPendingExpiresAt = null;
        user.twoFactorRecoveryCodeHashes = [];
        user.twoFactorLastUsedStep = null;
        await user.save();
        return res.json({
            success: true,
            message: "Two-factor authentication has been reset for this user.",
            data: { _id: String(user._id), twoFactorEnabled: false },
        });
    } catch (error) {
        return next(error);
    }
}

// ===== Customer Segments =====
export async function listCustomerSegments(req, res, next) {
    try {
        await ensureDefaultSegments();
        const [segments, { users }] = await Promise.all([
            CustomerSegment.find({}).sort({ createdAt: -1 }).lean(),
            buildAdminUsersData(),
        ]);

        const coveredIds = new Set();
        let savedRules = 0;
        let multiRuleCount = 0;

        const enriched = segments.map((seg) => {
            const matched = users.filter((u) => matchesSegment(u, seg));
            if (seg.status === "active") {
                matched.forEach((u) => coveredIds.add(u._id));
            }
            const rLen = Array.isArray(seg.rules) ? seg.rules.length : 0;
            if (seg.status !== "archived") {
                savedRules += rLen;
                if (rLen > 1) multiRuleCount += 1;
            }
            return {
                ...seg,
                _id: String(seg._id),
                matchingCount: matched.length,
                sampleUsers: matched.slice(0, 4).map((u) => ({
                    _id: u._id,
                    name: u.name,
                })),
                matchingUsers: matched.map((u) => ({
                    _id: u._id,
                    name: u.name,
                    email: u.email,
                    segment: u.segment,
                    marketingStatus: u.marketingStatus,
                    ordersCount: u.ordersCount,
                    totalSpent: u.totalSpent,
                    location: u.location,
                    isActive: u.isActive,
                })),
            };
        });

        const liveSegments = enriched.filter((s) => s.status !== "archived");

        return res.json({
            success: true,
            data: {
                summary: {
                    activeSegments: liveSegments.filter((s) => s.status === "active").length,
                    totalSaved: liveSegments.length,
                    customersCovered: coveredIds.size,
                    totalCustomers: users.length,
                    savedRules,
                    multiRuleSegments: multiRuleCount,
                },
                segments: enriched,
            },
        });
    } catch (error) {
        return next(error);
    }
}

export async function createCustomerSegment(req, res, next) {
    try {
        const name = String(req.body?.name || "").trim();
        if (!name || name.length > 120) {
            return res.status(400).json({ success: false, message: "Enter a segment name (up to 120 characters)." });
        }
        const rules = sanitizeRules(req.body?.rules);
        if (!rules.length) {
            return res.status(400).json({ success: false, message: "Add at least one rule." });
        }
        const matchMode = req.body?.matchMode === "any" ? "any" : "all";
        const status = ["active", "paused", "archived"].includes(req.body?.status)
            ? req.body.status
            : "active";

        const created = await CustomerSegment.create({ name, matchMode, rules, status });
        return res.status(201).json({ success: true, message: "Segment created.", data: created });
    } catch (error) {
        return next(error);
    }
}

export async function updateCustomerSegment(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.segmentId)) {
            return res.status(400).json({ success: false, message: "Invalid segment ID." });
        }
        const seg = await CustomerSegment.findById(req.params.segmentId);
        if (!seg) {
            return res.status(404).json({ success: false, message: "Segment not found." });
        }
        if (req.body?.name !== undefined) {
            const name = String(req.body.name || "").trim();
            if (!name || name.length > 120) {
                return res.status(400).json({ success: false, message: "Enter a valid segment name." });
            }
            seg.name = name;
        }
        if (req.body?.matchMode !== undefined) {
            seg.matchMode = req.body.matchMode === "any" ? "any" : "all";
        }
        if (req.body?.rules !== undefined) {
            const rules = sanitizeRules(req.body.rules);
            if (!rules.length) {
                return res.status(400).json({ success: false, message: "Add at least one rule." });
            }
            seg.rules = rules;
        }
        if (req.body?.status !== undefined) {
            if (!["active", "paused", "archived"].includes(req.body.status)) {
                return res.status(400).json({ success: false, message: "Invalid status." });
            }
            seg.status = req.body.status;
        }
        await seg.save();
        return res.json({ success: true, message: "Segment updated.", data: seg });
    } catch (error) {
        return next(error);
    }
}

export async function duplicateCustomerSegment(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.segmentId)) {
            return res.status(400).json({ success: false, message: "Invalid segment ID." });
        }
        const seg = await CustomerSegment.findById(req.params.segmentId).lean();
        if (!seg) {
            return res.status(404).json({ success: false, message: "Segment not found." });
        }
        const copy = await CustomerSegment.create({
            name: `${seg.name} copy`.slice(0, 120),
            matchMode: seg.matchMode,
            rules: seg.rules,
            status: "paused",
        });
        return res.status(201).json({ success: true, message: "Segment duplicated.", data: copy });
    } catch (error) {
        return next(error);
    }
}

export async function deleteCustomerSegment(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.segmentId)) {
            return res.status(400).json({ success: false, message: "Invalid segment ID." });
        }
        const deleted = await CustomerSegment.findByIdAndDelete(req.params.segmentId);
        if (!deleted) {
            return res.status(404).json({ success: false, message: "Segment not found." });
        }
        return res.json({ success: true, message: "Segment deleted." });
    } catch (error) {
        return next(error);
    }
}
