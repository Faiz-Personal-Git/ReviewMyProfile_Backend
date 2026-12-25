import mongoose from "mongoose";
import Promotion from "../models/promotion.model.js";
import Campaign from "../models/campaign.model.js";
import UserSession from "../models/userSession.model.js";

function slugifyToken(value = "") {
  return String(value || "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80);
}

function cleanText(value, max = 200) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, max);
}

function parseOptionalDate(value) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function isPromotionLive(promo, now = new Date()) {
  if (!promo || promo.isArchived || promo.status !== "active") return false;
  if (promo.startDate && new Date(promo.startDate) > now) return false;
  if (promo.endDate && new Date(promo.endDate) < now) return false;
  return true;
}

/**
 * GET /api/v1/promotions/active (Public)
 * Used by storefront announcement bar & cart/product offer badges.
 */
export async function getActivePromotions(req, res, next) {
  try {
    const now = new Date();
    const list = await Promotion.find({
      isArchived: false,
      status: "active",
      $and: [
        { $or: [{ startDate: null }, { startDate: { $lte: now } }] },
        { $or: [{ endDate: null }, { endDate: { $gte: now } }] },
      ],
    })
      .select("name offerType discountType discountValue minOrderAmount targetScope audience bannerText showBanner startDate endDate")
      .sort({ updatedAt: -1 })
      .lean();

    const liveBanner = list.find((p) => p.showBanner !== false) || null;
    return res.status(200).json({
      success: true,
      data: {
        promotions: list,
        activeBanner: liveBanner,
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/admin/promotions
 */
export async function listPromotions(req, res, next) {
  try {
    const archived = req.query.archived === "true";
    const status = cleanText(req.query.status || "", 20);
    const search = cleanText(req.query.search || "", 100);

    const query = { isArchived: archived };
    if (["draft", "scheduled", "active", "ended"].includes(status)) {
      query.status = status;
    }
    if (search) {
      query.name = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    }

    const items = await Promotion.find(query).sort({ createdAt: -1 }).lean();
    const allCount = await Promotion.countDocuments({ isArchived: false });
    const activeCount = await Promotion.countDocuments({ isArchived: false, status: "active" });
    const scheduledCount = await Promotion.countDocuments({ isArchived: false, status: "scheduled" });
    const draftCount = await Promotion.countDocuments({ isArchived: false, status: "draft" });

    return res.status(200).json({
      success: true,
      data: {
        items,
        summary: {
          total: allCount,
          active: activeCount,
          scheduled: scheduledCount,
          draft: draftCount,
        },
      },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/v1/admin/promotions
 */
export async function createPromotion(req, res, next) {
  try {
    const body = req.body || {};
    const name = cleanText(body.name, 120);
    if (!name) {
      return res.status(400).json({ success: false, message: "Promotion name is required." });
    }
    const discountType = body.discountType === "flat" ? "flat" : "percentage";
    const discountValue = Math.max(0, Number(body.discountValue) || 0);
    if (discountType === "percentage" && discountValue > 100) {
      return res.status(400).json({ success: false, message: "Percentage discount cannot exceed 100%." });
    }

    const promo = await Promotion.create({
      name,
      offerType: ["seasonal", "flash_sale", "bundle", "first_order", "festive"].includes(body.offerType)
        ? body.offerType
        : "seasonal",
      discountType,
      discountValue,
      minOrderAmount: Math.max(0, Number(body.minOrderAmount) || 0),
      targetScope: ["all", "products", "plans"].includes(body.targetScope) ? body.targetScope : "all",
      audience: ["all", "vip", "returning", "new"].includes(body.audience) ? body.audience : "all",
      channel: ["website", "all_channels"].includes(body.channel) ? body.channel : "website",
      bannerText: cleanText(body.bannerText, 180),
      showBanner: body.showBanner !== false,
      startDate: parseOptionalDate(body.startDate),
      endDate: parseOptionalDate(body.endDate),
      status: ["draft", "scheduled", "active", "ended"].includes(body.status) ? body.status : "draft",
      createdBy: req.user?.id || null,
    });

    return res.status(201).json({
      success: true,
      message: "Promotion created.",
      data: promo,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/v1/admin/promotions/:id
 */
export async function updatePromotion(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: "Invalid promotion ID." });
    }
    const body = req.body || {};
    const update = {};

    if (body.name !== undefined) {
      const name = cleanText(body.name, 120);
      if (!name) return res.status(400).json({ success: false, message: "Promotion name is required." });
      update.name = name;
    }
    if (["seasonal", "flash_sale", "bundle", "first_order", "festive"].includes(body.offerType)) {
      update.offerType = body.offerType;
    }
    if (body.discountType === "flat" || body.discountType === "percentage") {
      update.discountType = body.discountType;
    }
    if (body.discountValue !== undefined) {
      const val = Math.max(0, Number(body.discountValue) || 0);
      if ((update.discountType || body.discountType) === "percentage" && val > 100) {
        return res.status(400).json({ success: false, message: "Percentage discount cannot exceed 100%." });
      }
      update.discountValue = val;
    }
    if (body.minOrderAmount !== undefined) update.minOrderAmount = Math.max(0, Number(body.minOrderAmount) || 0);
    if (["all", "products", "plans"].includes(body.targetScope)) update.targetScope = body.targetScope;
    if (["all", "vip", "returning", "new"].includes(body.audience)) update.audience = body.audience;
    if (["website", "all_channels"].includes(body.channel)) update.channel = body.channel;
    if (body.bannerText !== undefined) update.bannerText = cleanText(body.bannerText, 180);
    if (typeof body.showBanner === "boolean") update.showBanner = body.showBanner;
    if (body.startDate !== undefined) update.startDate = parseOptionalDate(body.startDate);
    if (body.endDate !== undefined) update.endDate = parseOptionalDate(body.endDate);
    if (["draft", "scheduled", "active", "ended"].includes(body.status)) update.status = body.status;
    if (typeof body.isArchived === "boolean") update.isArchived = body.isArchived;

    const promo = await Promotion.findByIdAndUpdate(id, { $set: update }, { new: true });
    if (!promo) return res.status(404).json({ success: false, message: "Promotion not found." });

    return res.status(200).json({
      success: true,
      message: "Promotion updated.",
      data: promo,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * DELETE /api/v1/admin/promotions/:id
 */
export async function deletePromotion(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: "Invalid promotion ID." });
    }
    const deleted = await Promotion.findByIdAndDelete(id);
    if (!deleted) return res.status(404).json({ success: false, message: "Promotion not found." });
    await Campaign.updateMany({ linkedPromotion: id }, { $set: { linkedPromotion: null } });

    return res.status(200).json({ success: true, message: "Promotion deleted." });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/admin/campaigns
 * Also attaches live UTM visit counts from Site Activity (UserSession)!
 */
export async function listCampaigns(req, res, next) {
  try {
    const archived = req.query.archived === "true";
    const status = cleanText(req.query.status || "", 20);
    const search = cleanText(req.query.search || "", 100);

    const query = { isArchived: archived };
    if (["draft", "scheduled", "active", "ended"].includes(status)) {
      query.status = status;
    }
    if (search) {
      query.name = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    }

    const [items, allCampaigns, utmAgg] = await Promise.all([
      Campaign.find(query)
        .populate("linkedPromotion", "name discountType discountValue status")
        .sort({ createdAt: -1 })
        .lean(),
      Campaign.find({ isArchived: false }).select("budget status").lean(),
      UserSession.aggregate([
        { $match: { utmCampaign: { $ne: "" } } },
        { $group: { _id: { $toLower: "$utmCampaign" }, visits: { $sum: 1 } } },
      ]).catch(() => []),
    ]);

    const visitsByCampaign = new Map(
      utmAgg.map((row) => [String(row._id || "").toLowerCase(), row.visits || 0])
    );

    const enriched = items.map((c) => ({
      ...c,
      liveVisits: visitsByCampaign.get(String(c.utmCampaign || "").toLowerCase()) || 0,
    }));

    const summary = {
      total: allCampaigns.length,
      budgetPlanned: allCampaigns.reduce((acc, c) => acc + (Number(c.budget) || 0), 0),
      active: allCampaigns.filter((c) => c.status === "active").length,
      scheduled: allCampaigns.filter((c) => c.status === "scheduled").length,
      draft: allCampaigns.filter((c) => c.status === "draft").length,
    };

    return res.status(200).json({
      success: true,
      data: { items: enriched, summary },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/v1/admin/campaigns
 */
export async function createCampaign(req, res, next) {
  try {
    const body = req.body || {};
    const name = cleanText(body.name, 120);
    if (!name) return res.status(400).json({ success: false, message: "Campaign name is required." });

    const channel = ["email", "whatsapp", "instagram", "facebook", "google_ads", "social", "other"].includes(body.channel)
      ? body.channel
      : "instagram";

    const utmSource = slugifyToken(body.utmSource || channel);
    const utmMedium = slugifyToken(
      body.utmMedium || (channel === "email" ? "email" : channel === "google_ads" ? "cpc" : "social")
    );
    const utmCampaign = slugifyToken(body.utmCampaign || name);
    const targetPath = cleanText(body.targetPath || "/products", 200);
    const normalizedPath = targetPath.startsWith("/") ? targetPath : `/${targetPath}`;
    const linkedPromotion =
      body.linkedPromotion && mongoose.isValidObjectId(body.linkedPromotion)
        ? body.linkedPromotion
        : null;

    const campaign = await Campaign.create({
      name,
      channel,
      audience: ["all", "vip", "returning", "new"].includes(body.audience) ? body.audience : "all",
      linkedPromotion,
      budget: Math.max(0, Number(body.budget) || 0),
      targetPath: normalizedPath,
      utmSource,
      utmMedium,
      utmCampaign,
      notes: cleanText(body.notes, 500),
      status: ["draft", "scheduled", "active", "ended"].includes(body.status) ? body.status : "draft",
      createdBy: req.user?.id || null,
    });

    const populated = await Campaign.findById(campaign._id)
      .populate("linkedPromotion", "name discountType discountValue status")
      .lean();

    return res.status(201).json({
      success: true,
      message: "Campaign created.",
      data: { ...populated, liveVisits: 0 },
    });
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/v1/admin/campaigns/:id
 */
export async function updateCampaign(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: "Invalid campaign ID." });
    }
    const body = req.body || {};
    const update = {};

    if (body.name !== undefined) {
      const name = cleanText(body.name, 120);
      if (!name) return res.status(400).json({ success: false, message: "Campaign name is required." });
      update.name = name;
    }
    if (["email", "whatsapp", "instagram", "facebook", "google_ads", "social", "other"].includes(body.channel)) {
      update.channel = body.channel;
    }
    if (["all", "vip", "returning", "new"].includes(body.audience)) update.audience = body.audience;
    if (body.linkedPromotion !== undefined) {
      update.linkedPromotion =
        body.linkedPromotion && mongoose.isValidObjectId(body.linkedPromotion)
          ? body.linkedPromotion
          : null;
    }
    if (body.budget !== undefined) update.budget = Math.max(0, Number(body.budget) || 0);
    if (body.targetPath !== undefined) {
      const raw = cleanText(body.targetPath || "/products", 200);
      update.targetPath = raw.startsWith("/") ? raw : `/${raw}`;
    }
    if (body.utmSource !== undefined) update.utmSource = slugifyToken(body.utmSource);
    if (body.utmMedium !== undefined) update.utmMedium = slugifyToken(body.utmMedium);
    if (body.utmCampaign !== undefined) update.utmCampaign = slugifyToken(body.utmCampaign);
    if (body.notes !== undefined) update.notes = cleanText(body.notes, 500);
    if (["draft", "scheduled", "active", "ended"].includes(body.status)) update.status = body.status;
    if (typeof body.isArchived === "boolean") update.isArchived = body.isArchived;

    const updated = await Campaign.findByIdAndUpdate(id, { $set: update }, { new: true })
      .populate("linkedPromotion", "name discountType discountValue status")
      .lean();
    if (!updated) return res.status(404).json({ success: false, message: "Campaign not found." });

    return res.status(200).json({
      success: true,
      message: "Campaign updated.",
      data: updated,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * DELETE /api/v1/admin/campaigns/:id
 */
export async function deleteCampaign(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: "Invalid campaign ID." });
    }
    const deleted = await Campaign.findByIdAndDelete(id);
    if (!deleted) return res.status(404).json({ success: false, message: "Campaign not found." });
    return res.status(200).json({ success: true, message: "Campaign deleted." });
  } catch (error) {
    next(error);
  }
}

export { isPromotionLive };
