import mongoose from "mongoose";
import BusinessEvent from "../models/businessEvent.model.js";
import BusinessTeamMember from "../models/businessTeamMember.model.js";
import CompanyProfile from "../models/companyProfile.model.js";
import DigitalProfile from "../models/digitalProfile.model.js";
import DigitalProfileLead from "../models/digitalProfileLead.model.js";
import DigitalProfileScan from "../models/digitalProfileScan.model.js";
import User from "../models/user.model.js";

function toEventSlug(raw = "") {
    return String(raw || "")
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 60);
}

async function resolveOwnerCompanyScope(req, res) {
    const company = await CompanyProfile.findOne({ ownerUserId: req.user.id }).lean();
    if (!company) {
        res.status(403).json({
            success: false,
            message: "Only the business owner can access company-wide leads and events.",
        });
        return null;
    }

    const [ownerProfile, ownerUser, teamMembers] = await Promise.all([
        DigitalProfile.findOne({ companyId: company._id, profileKind: "business" })
            .select("_id slug userId")
            .lean(),
        User.findById(req.user.id).select("_id name businessProfile.displayName").lean(),
        BusinessTeamMember.find({ companyId: company._id })
            .populate("employeeUserId", "_id name businessProfile.displayName")
            .populate("profileId", "_id slug")
            .lean(),
    ]);

    const memberMap = new Map();
    const profileIds = [];
    const userIds = [String(req.user.id)];

    if (ownerProfile?._id) profileIds.push(ownerProfile._id);
    memberMap.set(String(req.user.id), {
        userId: String(req.user.id),
        name: ownerUser?.businessProfile?.displayName || ownerUser?.name || company.companyName || "Owner",
        slug: ownerProfile?.slug || "",
        isOwner: true,
    });

    for (const tm of teamMembers) {
        const uid = tm.employeeUserId?._id ? String(tm.employeeUserId._id) : null;
        if (!uid) continue;
        if (!userIds.includes(uid)) userIds.push(uid);
        if (tm.profileId?._id) profileIds.push(tm.profileId._id);
        memberMap.set(uid, {
            userId: uid,
            name:
                tm.employeeUserId?.businessProfile?.displayName ||
                tm.employeeUserId?.name ||
                "Team member",
            slug: tm.profileId?.slug || "",
            designation: tm.designation || "",
            isOwner: false,
        });
    }

    return { company, ownerProfile, memberMap, profileIds, userIds };
}

/* ==================== 1. CENTRAL LEADS INBOX ==================== */

export async function getBusinessCentralLeads(req, res, next) {
    try {
        const scope = await resolveOwnerCompanyScope(req, res);
        if (!scope) return;

        const { company, memberMap, profileIds, userIds } = scope;
        const baseFilter = {
            $or: [
                { companyId: company._id },
                ...(profileIds.length ? [{ profileId: { $in: profileIds } }] : []),
                { userId: { $in: userIds.map((id) => new mongoose.Types.ObjectId(id)) } },
            ],
        };

        const statusFilter = ["new", "contacted", "won", "lost"].includes(req.query.status)
            ? req.query.status
            : "";
        const memberUserId = String(req.query.memberUserId || "").trim();
        const eventTag = String(req.query.eventTag || "").trim().toLowerCase();
        const search = String(req.query.q || "").trim().toLowerCase();

        const [allLeadsRaw, events] = await Promise.all([
            DigitalProfileLead.find(baseFilter)
                .sort({ createdAt: -1 })
                .limit(500)
                .select("profileId userId name phone phoneCountryCode email message leadType status notes eventTag country createdAt"),
            BusinessEvent.find({ companyId: company._id })
                .select("name tag")
                .sort({ createdAt: -1 })
                .lean(),
        ]);

        const summary = { total: 0, new: 0, contacted: 0, won: 0, lost: 0 };
        const enrichedAll = allLeadsRaw.map((doc) => {
            const lead = doc.toObject ? doc.toObject() : doc;
            const owner = memberMap.get(String(lead.userId)) || {
                userId: String(lead.userId),
                name: "Team member",
                slug: "",
                isOwner: false,
            };
            const st = ["new", "contacted", "won", "lost"].includes(lead.status) ? lead.status : "new";
            summary.total += 1;
            summary[st] += 1;
            return {
                ...lead,
                status: st,
                ownerName: owner.name,
                ownerSlug: owner.slug,
                isOwner: owner.isOwner,
            };
        });

        const leads = enrichedAll.filter((lead) => {
            if (statusFilter && lead.status !== statusFilter) return false;
            if (memberUserId && String(lead.userId) !== memberUserId) return false;
            if (eventTag && String(lead.eventTag || "").toLowerCase() !== eventTag) return false;
            if (search) {
                const hay = `${lead.name} ${lead.email} ${lead.phone} ${lead.message} ${lead.notes} ${lead.ownerName} ${lead.eventTag}`.toLowerCase();
                if (!hay.includes(search)) return false;
            }
            return true;
        });

        return res.status(200).json({
            success: true,
            data: {
                leads,
                summary,
                members: Array.from(memberMap.values()),
                events,
            },
        });
    } catch (error) {
        next(error);
    }
}

export async function updateBusinessCentralLead(req, res, next) {
    try {
        const scope = await resolveOwnerCompanyScope(req, res);
        if (!scope) return;

        const { leadId } = req.params;
        if (!mongoose.isValidObjectId(leadId)) {
            return res.status(400).json({ success: false, message: "Invalid lead ID." });
        }

        const { company, profileIds, userIds } = scope;
        const allowedFilter = {
            _id: leadId,
            $or: [
                { companyId: company._id },
                ...(profileIds.length ? [{ profileId: { $in: profileIds } }] : []),
                { userId: { $in: userIds.map((id) => new mongoose.Types.ObjectId(id)) } },
            ],
        };

        const patch = {};
        if (req.body?.status !== undefined) {
            const st = String(req.body.status);
            if (!["new", "contacted", "won", "lost"].includes(st)) {
                return res.status(400).json({ success: false, message: "Invalid lead status." });
            }
            patch.status = st;
        }
        if (req.body?.notes !== undefined) {
            patch.notes = String(req.body.notes || "").trim().slice(0, 1000);
        }
        if (req.body?.eventTag !== undefined) {
            patch.eventTag = String(req.body.eventTag || "").trim().toLowerCase().slice(0, 80);
        }

        const updated = await DigitalProfileLead.findOneAndUpdate(
            allowedFilter,
            { $set: patch },
            { new: true }
        ).select("name phone phoneCountryCode email message leadType status notes eventTag country createdAt");

        if (!updated) {
            return res.status(404).json({ success: false, message: "Lead not found." });
        }
        return res.status(200).json({ success: true, data: { lead: updated } });
    } catch (error) {
        next(error);
    }
}

export async function deleteBusinessCentralLead(req, res, next) {
    try {
        const scope = await resolveOwnerCompanyScope(req, res);
        if (!scope) return;

        const { leadId } = req.params;
        if (!mongoose.isValidObjectId(leadId)) {
            return res.status(400).json({ success: false, message: "Invalid lead ID." });
        }

        const { company, profileIds, userIds } = scope;
        const deleted = await DigitalProfileLead.findOneAndDelete({
            _id: leadId,
            $or: [
                { companyId: company._id },
                ...(profileIds.length ? [{ profileId: { $in: profileIds } }] : []),
                { userId: { $in: userIds.map((id) => new mongoose.Types.ObjectId(id)) } },
            ],
        }).lean();

        if (!deleted) {
            return res.status(404).json({ success: false, message: "Lead not found." });
        }
        return res.status(200).json({ success: true, message: "Lead deleted." });
    } catch (error) {
        next(error);
    }
}

/* ==================== 2. EVENT / EXHIBITION MODE ==================== */

export async function listBusinessEvents(req, res, next) {
    try {
        const scope = await resolveOwnerCompanyScope(req, res);
        if (!scope) return;

        const { company, ownerProfile, memberMap, profileIds, userIds } = scope;
        const events = await BusinessEvent.find({ companyId: company._id })
            .sort({ createdAt: -1 })
            .lean();

        const tags = events.map((e) => e.tag).filter(Boolean);
        const [scansByTag, leads] = tags.length
            ? await Promise.all([
                DigitalProfileScan.aggregate([
                    {
                        $match: {
                            $or: [
                                ...(profileIds.length ? [{ profileId: { $in: profileIds } }] : []),
                                { userId: { $in: userIds.map((id) => new mongoose.Types.ObjectId(id)) } },
                            ],
                            tagLabel: { $in: tags },
                        },
                    },
                    { $group: { _id: { tag: "$tagLabel", userId: "$userId" }, count: { $sum: 1 } } },
                ]),
                DigitalProfileLead.find({
                    $or: [
                        { companyId: company._id },
                        ...(profileIds.length ? [{ profileId: { $in: profileIds } }] : []),
                        { userId: { $in: userIds.map((id) => new mongoose.Types.ObjectId(id)) } },
                    ],
                    eventTag: { $in: tags },
                })
                    .select("eventTag userId status")
                    .lean(),
            ])
            : [[], []];

        const scanMap = new Map();
        for (const row of scansByTag) {
            const key = String(row._id?.tag || "").toLowerCase();
            scanMap.set(key, (scanMap.get(key) || 0) + row.count);
        }

        const enrichedEvents = events.map((ev) => {
            const scans = scanMap.get(ev.tag) || 0;
            const evLeads = leads.filter((l) => String(l.eventTag || "").toLowerCase() === ev.tag);
            const won = evLeads.filter((l) => l.status === "won").length;
            const leadCountsByMember = new Map();
            for (const l of evLeads) {
                const uid = String(l.userId);
                leadCountsByMember.set(uid, (leadCountsByMember.get(uid) || 0) + 1);
            }
            let topMember = "";
            let topCount = 0;
            for (const [uid, cnt] of leadCountsByMember.entries()) {
                if (cnt > topCount) {
                    topCount = cnt;
                    topMember = memberMap.get(uid)?.name || "Team member";
                }
            }
            return {
                ...ev,
                stats: {
                    scans,
                    leads: evLeads.length,
                    won,
                    conversionRate: scans > 0 ? Math.round((evLeads.length / scans) * 100) : 0,
                    topMember,
                },
            };
        });

        return res.status(200).json({
            success: true,
            data: {
                companySlug: company.slug,
                ownerProfileSlug: ownerProfile?.slug || company.slug,
                events: enrichedEvents,
            },
        });
    } catch (error) {
        next(error);
    }
}

export async function createBusinessEvent(req, res, next) {
    try {
        const scope = await resolveOwnerCompanyScope(req, res);
        if (!scope) return;

        const name = String(req.body?.name || "").trim();
        if (!name || name.length < 2) {
            return res.status(400).json({ success: false, message: "Enter an event name." });
        }
        const tag = toEventSlug(req.body?.tag || name);
        if (!tag) {
            return res.status(400).json({ success: false, message: "Enter a valid event tag." });
        }

        const exists = await BusinessEvent.exists({ companyId: scope.company._id, tag });
        if (exists) {
            return res.status(409).json({
                success: false,
                message: `An event with tag "${tag}" already exists.`,
            });
        }

        const event = await BusinessEvent.create({
            companyId: scope.company._id,
            ownerUserId: req.user.id,
            name: name.slice(0, 140),
            tag,
            location: String(req.body?.location || "").trim().slice(0, 160),
            startDate: String(req.body?.startDate || "").trim().slice(0, 20),
            endDate: String(req.body?.endDate || "").trim().slice(0, 20),
            budget: Math.max(0, Number(req.body?.budget) || 0),
            notes: String(req.body?.notes || "").trim().slice(0, 1000),
            isActive: req.body?.isActive !== false,
        });

        return res.status(201).json({ success: true, data: { event } });
    } catch (error) {
        next(error);
    }
}

export async function updateBusinessEvent(req, res, next) {
    try {
        const scope = await resolveOwnerCompanyScope(req, res);
        if (!scope) return;

        const { eventId } = req.params;
        if (!mongoose.isValidObjectId(eventId)) {
            return res.status(400).json({ success: false, message: "Invalid event ID." });
        }

        const patch = {};
        if (req.body?.name !== undefined) {
            const name = String(req.body.name || "").trim();
            if (!name) return res.status(400).json({ success: false, message: "Event name is required." });
            patch.name = name.slice(0, 140);
        }
        if (req.body?.location !== undefined) patch.location = String(req.body.location || "").trim().slice(0, 160);
        if (req.body?.startDate !== undefined) patch.startDate = String(req.body.startDate || "").trim().slice(0, 20);
        if (req.body?.endDate !== undefined) patch.endDate = String(req.body.endDate || "").trim().slice(0, 20);
        if (req.body?.budget !== undefined) patch.budget = Math.max(0, Number(req.body.budget) || 0);
        if (req.body?.notes !== undefined) patch.notes = String(req.body.notes || "").trim().slice(0, 1000);
        if (req.body?.isActive !== undefined) patch.isActive = Boolean(req.body.isActive);

        const event = await BusinessEvent.findOneAndUpdate(
            { _id: eventId, companyId: scope.company._id },
            { $set: patch },
            { new: true }
        ).lean();
        if (!event) {
            return res.status(404).json({ success: false, message: "Event not found." });
        }
        return res.status(200).json({ success: true, data: { event } });
    } catch (error) {
        next(error);
    }
}

export async function deleteBusinessEvent(req, res, next) {
    try {
        const scope = await resolveOwnerCompanyScope(req, res);
        if (!scope) return;

        const { eventId } = req.params;
        if (!mongoose.isValidObjectId(eventId)) {
            return res.status(400).json({ success: false, message: "Invalid event ID." });
        }
        const deleted = await BusinessEvent.findOneAndDelete({
            _id: eventId,
            companyId: scope.company._id,
        }).lean();
        if (!deleted) {
            return res.status(404).json({ success: false, message: "Event not found." });
        }
        return res.status(200).json({ success: true, message: "Event deleted." });
    } catch (error) {
        next(error);
    }
}
