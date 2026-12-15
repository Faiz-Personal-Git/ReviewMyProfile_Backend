import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import QRCode from "qrcode";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import BusinessTeamMember from "../models/businessTeamMember.model.js";
import CompanyProfile from "../models/companyProfile.model.js";
import DigitalProfile from "../models/digitalProfile.model.js";
import DigitalProfileEvent from "../models/digitalProfileEvent.model.js";
import DigitalProfileLead from "../models/digitalProfileLead.model.js";
import DigitalProfileScan from "../models/digitalProfileScan.model.js";
import Order from "../models/order.model.js";
import Plan from "../models/plan.model.js";
import Package from "../models/package.model.js";
import Subscription from "../models/subscription.model.js";
import User from "../models/user.model.js";
import { configuration } from "../config/configuration.js";
import { verifyTurnstileToken } from "../services/turnstile.service.js";
import { getOwnedProductOrder } from "./googleReviewDashboard.controller.js";

const productKinds = {
    "creator-profile": "creator",
    "professional-profile": "professional",
    "business-profile": "business"
};
const allowedThemes = {
    "creator-profile": ["creator", "studio", "midnight", "clean"],
    "professional-profile": ["professional", "clean", "midnight"],
    "business-profile": ["business", "professional", "studio", "clean"]
};
const allowedProfileColors = ["#788879", "#ffffff", "#252b29", "#a3423b", "#32765a", "#425f93"];
const profileFields = new Set([
    "displayName", "profilePhoto", "coverPhoto", "headline", "bio", "about", "contact", "contactEmail", "contactPhone", "contactPhoneCountryCode", "website", "location",
    "socialLinks", "customLinks", "ctas", "gallery", "videos", "embeds", "files", "services", "faqs", "testimonials", "customFields", "products",
    "openingHours", "bookingUrl", "socialPosts", "emailSignature", "tagActions", "reviewCollectionEnabled", "reviewUrl", "leadCaptureEnabled", "language", "languages", "theme",
    "slug", "themeColor", "experience", "education", "skills", "certifications", "resumeUrl", "resumeFileName", "portfolio", "niche", "audience", "collaborationEmail", "companyName",
    "designation", "dateOfBirth", "gender", "medicalInfo", "featuredContent", "vcardEnabled", "creatorPlatform", "creatorHandle", "appleMusicUrl"
]);
const companyFields = new Set([
    "companyName", "slug", "logo", "coverImages", "tagline", "about", "description", "services", "products", "gallery", "videos", "articles", "testimonials", "contact",
    "location", "openingHours", "socialLinks", "customLinks", "ctas", "bookingUrl", "embeds", "faqs", "documents", "theme"
]);
const businessUserFields = new Set(["displayName", "slug", "designation", "dateOfBirth", "gender", "contactEmail", "contactPhone", "contactPhoneCountryCode", "profilePhoto", "bio", "medicalInfo", "experience", "education", "certifications"]);
const businessDocumentTypes = new Set(["Company Profile / Brochure", "Pitch Deck / Investor Deck", "Product Catalog", "Portfolio", "Resume / CV (PDF)", "Client Testimonials", "Service Menu / Rate Card", "Awards & Recognition", "Work Samples / Case Studies", "Training Certificates", "Recommendation Letters", "GST Certificate", "ISO / Compliance Certificates", "User Manuals", "Others"]);
const businessDocumentMimeByExtension = {
    ".pdf": "application/pdf", ".doc": "application/msword", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".ppt": "application/vnd.ms-powerpoint", ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".xls": "application/vnd.ms-excel", ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png"
};
const businessDocumentDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../uploads/business-documents");
const mediaDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../uploads/digital-profiles");

function safeObject(input, allowed, maxLength = 180000) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return {};
    const clean = {};
    for (const key of allowed) {
        const value = input[key];
        if (value !== undefined && (Array.isArray(value) ? value.length <= 80 : typeof value !== "string" || value.length <= 10000)) clean[key] = value;
    }
    if (Buffer.byteLength(JSON.stringify(clean)) > maxLength) return null;
    return clean;
}

function normalizePhonePair(container, numberKey, codeKey, required = false) {
    if (!container || typeof container !== "object" || container[numberKey] === undefined && container[codeKey] === undefined) return "";
    const number = String(container[numberKey] || "");
    const code = String(container[codeKey] || "+91");
    if (number && !/^\d{4,15}$/.test(number)) return "Phone numbers can contain digits only (4–15 digits).";
    if ((required || number) && !/^\+\d{1,4}$/.test(code)) return "Choose a valid phone country code.";
    container[numberKey] = number;
    container[codeKey] = code;
    return "";
}

function createSlug(value) {
    return String(value || "profile").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || `business-${randomBytes(3).toString("hex")}`;
}

function profileSlugBase(value) {
    const name = String(value || "profile").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").trim();
    const parts = name.split(/[^a-z0-9]+/).filter(Boolean);
    return (parts.length > 1 ? `${parts[0]}.${parts[parts.length - 1]}` : parts[0] || "profile").slice(0, 39);
}

async function uniqueProfileSlug(value, excludedId = null) {
    const base = profileSlugBase(value);
        const query = (slug) => ({ ...(excludedId ? { _id: { $ne: excludedId } } : {}), $or: [{ slug }, { previousSlugs: slug, productSlug: { $nin: ["creator-profile", "professional-profile"] } }] });
    if (!(await DigitalProfile.exists(query(base)))) return base;
    for (let suffix = 2; suffix < 10000; suffix += 1) {
        const candidate = `${base.slice(0, 36)}-${suffix}`;
        if (!(await DigitalProfile.exists(query(candidate)))) return candidate;
    }
    throw new Error("Could not generate an available profile URL.");
}

async function uniqueCompanySlug(value, excludedId = null) {
    const base = createSlug(value);
    const query = (slug) => ({ ...(excludedId ? { _id: { $ne: excludedId } } : {}), $or: [{ slug }, { previousSlugs: slug }] });
    if (!(await CompanyProfile.exists(query(base)))) return base;
    for (let suffix = 2; suffix < 10000; suffix += 1) {
        const candidate = `${base.slice(0, 36)}-${suffix}`;
        if (!(await CompanyProfile.exists(query(candidate)))) return candidate;
    }
    throw new Error("Could not generate an available business URL.");
}

async function ensureCompany(owner, order) {
    let company = await CompanyProfile.findOne({ ownerUserId: owner._id });
    if (!company) {
        const companyName = "My Company";
        company = await CompanyProfile.create({ ownerUserId: owner._id, ownerOrderId: order._id, companyName, slug: await uniqueCompanySlug(companyName) });
    }
    return company;
}

async function getOrCreateProfile(user, order, productSlug) {
    const requestedKind = productKinds[productSlug];
    let company = null;
    let profileKind = requestedKind;
    let companyId = null;
    if (productSlug === "business-profile") {
        if (user.accountType === "business_employee") {
            const membership = await BusinessTeamMember.findOne({ employeeUserId: user._id, status: { $ne: "suspended" } });
            if (!membership) return { profile: null, company: null, member: null };
            company = await CompanyProfile.findById(membership.companyId);
            companyId = company?._id || null;
            profileKind = "employee";
            if (!company) return { profile: null, company: null, member: membership };
        } else {
            company = await ensureCompany(user, order);
            companyId = company._id;
            if (user.accountType !== "business_owner") {
                user.accountType = "business_owner";
                await user.save();
            }
        }
    }
    let profile = await DigitalProfile.findOne({ userId: user._id, orderId: order._id, productSlug });
    if (!profile) {
        const theme = productSlug === "creator-profile" ? "creator" : "clean";
        profile = await DigitalProfile.create({ userId: user._id, orderId: order._id, productSlug, profileKind, companyId, slug: await uniqueProfileSlug(profileKind), theme, data: { displayName: "", profilePhoto: "", contactEmail: "", theme, socialLinks: [], customLinks: [], ctas: [], gallery: [], videos: [], services: [], faqs: [], testimonials: [], products: [], openingHours: [], socialPosts: [], experience: [], education: [], skills: [], certifications: [], languages: ["en"] } });
    }
    const legacyData = profile.data || {};
    let removedAccountDefaults = false;
    for (const [field, accountValue] of [["displayName", user.name], ["profilePhoto", user.profilePhoto], ["contactEmail", user.email]]) {
        if (accountValue && legacyData[field] === accountValue) { legacyData[field] = ""; removedAccountDefaults = true; }
    }
    if (removedAccountDefaults) { profile.data = legacyData; await profile.save(); }
    if (profile.companyId?.toString() !== companyId?.toString() && companyId) {
        profile.companyId = companyId;
        profile.profileKind = profileKind;
        await profile.save();
    }
    if (profileKind === "employee") await BusinessTeamMember.findOneAndUpdate({ employeeUserId: user._id }, { $set: { profileId: profile._id } });
    return { profile, company, member: profileKind === "employee" ? await BusinessTeamMember.findOne({ employeeUserId: user._id }) : null };
}

async function loadOwnedContext(req, res) {
    const productSlug = req.params.productSlug;
    if (!productKinds[productSlug]) {
        res.status(404).json({ success: false, message: "Profile type was not found." });
        return null;
    }
    const order = await getOwnedProductOrder(req.user.id, productSlug);
    if (!order) {
        res.status(403).json({ success: false, message: "An active subscription for this profile is required." });
        return null;
    }
    const user = await User.findById(req.user.id).select("name email phone profilePhoto businessProfile accountType parentBusinessOwnerId");
    if (!user) {
        res.status(404).json({ success: false, message: "Account was not found." });
        return null;
    }
    const { profile, company, member } = await getOrCreateProfile(user, order, productSlug);
    if (!profile) {
        res.status(403).json({ success: false, message: "This employee profile is not connected to an active company." });
        return null;
    }
    return { order, user, profile, company, member, productSlug };
}

export async function getDigitalProfileDashboard(req, res, next) {
    try {
        const context = await loadOwnedContext(req, res);
        if (!context) return;
        const { order, user, profile, company, member } = context;
        const [product, subscription, plan, leads] = await Promise.all([
            Package.findOne({ slug: context.productSlug }).select("name description"),
            Subscription.findOne({ orderId: order._id, $or: [{ userId: user._id }, { beneficiaryUserId: user._id }] }).sort({ createdAt: -1 }),
            Plan.findById(order.planId).select("recurringPrice billingInterval planName"),
            DigitalProfileLead.find({ profileId: profile._id }).sort({ createdAt: -1 }).limit(10).select("name phone email message leadType createdAt")
        ]);
        const clientUrl = (configuration.clientUrl || "http://localhost:5173").split(",")[0].replace(/\/$/, "");
        const profileUrl = `${clientUrl}/${company && (profile.profileKind === "business" || profile.profileKind === "employee") ? `${encodeURIComponent(company.slug)}/` : ""}${encodeURIComponent(profile.slug)}`;
        const publicUrl = `${profileUrl}?source=qr`;
        const nfcUrl = `${profileUrl}?source=nfc`;
        const qrCodeImage = await QRCode.toDataURL(publicUrl, { errorCorrectionLevel: "H", margin: 2, width: 700 });
        return res.status(200).json({ success: true, data: {
            product: { slug: context.productSlug, name: product?.name || context.productSlug, description: product?.description || "" },
            user, profile, company, member: member ? { status: member.status, designation: member.designation } : null,
            order: { id: order._id, orderNumber: order.orderNumber, orderStatus: order.orderStatus },
            leads,
            subscription: subscription ? { status: subscription.status, cancelAtPeriodEnd: subscription.cancelAtPeriodEnd, currentPeriodEnd: subscription.currentPeriodEnd, nextBillingDate: subscription.nextBillingDate } : null,
            plan: plan ? { name: plan.planName, price: plan.recurringPrice, interval: plan.billingInterval } : null,
            publicUrl, nfcUrl, qrCodeImage, canManageCompany: context.productSlug === "business-profile" && user.accountType === "business_owner", canManageSubscription: user.accountType !== "business_employee"
        } });
    } catch (error) { next(error); }
}

export async function getDigitalProfileLeads(req, res, next) {
    try {
        const context = await loadOwnedContext(req, res);
        if (!context) return;

        const requestedPage = Number.parseInt(req.query.page, 10);
        const page = Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
        const limit = 25;
        const filter = { profileId: context.profile._id, userId: context.user._id };
        const [leads, total] = await Promise.all([
            DigitalProfileLead.find(filter)
                .sort({ createdAt: -1, _id: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
                .select("name phone email message leadType country createdAt"),
            DigitalProfileLead.countDocuments(filter)
        ]);

        return res.status(200).json({
            success: true,
            data: {
                leads,
                pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) }
            }
        });
    } catch (error) { next(error); }
}

export async function checkDigitalProfileSlugAvailability(req, res, next) {
    try {
        const context = await loadOwnedContext(req, res);
        if (!context) return;
        const slug = String(req.query.slug || "").trim().toLowerCase();
        if (slug.length < 3 || slug.length > 40 || !/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(slug)) {
            return res.status(200).json({ success: true, data: { available: false, reason: "format" } });
        }
        if (["signin", "signup", "dashboard", "safety", "review", "profile", "digital", "payment", "admin", "products", "vehicle-profile", "car-sampark-tag"].includes(slug)) {
            return res.status(200).json({ success: true, data: { available: false, reason: "reserved" } });
        }
        const conflictQuery = { _id: { $ne: context.profile._id }, $or: [{ slug }, { previousSlugs: slug, productSlug: { $nin: ["creator-profile", "professional-profile"] } }] };
        const conflict = await DigitalProfile.exists(conflictQuery);
        return res.status(200).json({ success: true, data: { available: !conflict, reason: conflict ? "taken" : "available", suggestion: conflict ? await uniqueProfileSlug(slug, context.profile._id) : "" } });
    } catch (error) { next(error); }
}

export async function checkBusinessCompanySlugAvailability(req, res, next) {
    try {
        const context = await loadOwnedContext(req, res);
        if (!context) return;
        if (context.productSlug !== "business-profile" || context.user.accountType !== "business_owner" || !context.company) return res.status(403).json({ success: false, message: "Only the company owner can manage the business URL." });
        const slug = String(req.query.slug || "").trim().toLowerCase();
        if (slug.length < 3 || slug.length > 40 || !/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/.test(slug)) return res.status(200).json({ success: true, data: { available: false, reason: "format" } });
        if (["signin", "signup", "dashboard", "safety", "review", "profile", "digital", "payment", "admin", "products"].includes(slug)) return res.status(200).json({ success: true, data: { available: false, reason: "reserved" } });
        const conflict = await CompanyProfile.exists({ _id: { $ne: context.company._id }, $or: [{ slug }, { previousSlugs: slug }] });
        return res.status(200).json({ success: true, data: { available: !conflict, reason: conflict ? "taken" : "available", suggestion: conflict ? await uniqueCompanySlug(slug, context.company._id) : "" } });
    } catch (error) { next(error); }
}

export async function saveDigitalProfile(req, res, next) {
    try {
        const context = await loadOwnedContext(req, res);
        if (!context) return;
        const profileInput = safeObject(req.body?.profile, profileFields);
        if (!profileInput) return res.status(400).json({ success: false, message: "Profile content is too large. Reduce large text or media lists and save again." });
        const profilePhoneError = normalizePhonePair(profileInput, "contactPhone", "contactPhoneCountryCode");
        if (profilePhoneError) return res.status(400).json({ success: false, message: profilePhoneError });
        for (const experience of profileInput.experience || []) {
            const phoneError = normalizePhonePair(experience, "phone", "phoneCountryCode");
            if (phoneError) return res.status(400).json({ success: false, message: phoneError });
        }
        for (const key of ["socialLinks", "customLinks", "ctas", "gallery", "videos", "embeds", "files", "services", "faqs", "testimonials", "customFields", "products", "openingHours", "socialPosts", "experience", "education", "skills", "certifications", "portfolio", "tagActions", "languages"]) {
            if (profileInput[key] !== undefined && !Array.isArray(profileInput[key])) return res.status(400).json({ success: false, message: `${key} must be a list. Check the JSON format before saving.` });
        }
        if (context.productSlug === "business-profile") {
            if (profileInput.contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(profileInput.contactEmail))) return res.status(400).json({ success: false, message: "Enter a valid public contact email." });
            if (profileInput.dateOfBirth && Number.isNaN(Date.parse(profileInput.dateOfBirth))) return res.status(400).json({ success: false, message: "Enter a valid date of birth." });
            if (profileInput.gender && !["Female", "Male", "Non-binary", "Prefer not to say"].includes(profileInput.gender)) return res.status(400).json({ success: false, message: "Choose a valid gender option." });
            if (profileInput.medicalInfo && String(profileInput.medicalInfo).length > 5000) return res.status(400).json({ success: false, message: "Medical information must be 5,000 characters or fewer." });
        }
        const submittedSlug = typeof profileInput.slug === "string" ? profileInput.slug.trim().toLowerCase() : "";
        let requestedSlug = submittedSlug || String(context.profile.slug || "").trim().toLowerCase();
        if (submittedSlug === String(context.profile.slug || "").toLowerCase() && profileInput.displayName && String(profileInput.displayName).trim() !== String(context.profile.data?.displayName || "").trim()) requestedSlug = await uniqueProfileSlug(profileInput.displayName, context.profile._id);
        const slugPattern = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
        if (!slugPattern.test(requestedSlug) || requestedSlug.length > 40) {
            if (!submittedSlug || submittedSlug === String(context.profile.slug || "").toLowerCase()) requestedSlug = await uniqueProfileSlug(profileInput.displayName || "", context.profile._id);
            else return res.status(400).json({ success: false, message: "Profile link must be 3–40 characters, start and end with a letter or number, and contain only letters, numbers, dots, and hyphens." });
        }
        if (["signin", "signup", "dashboard", "safety", "review", "profile", "digital", "payment"].includes(requestedSlug)) return res.status(400).json({ success: false, message: "That profile link is reserved. Choose another slug." });
        const duplicate = await DigitalProfile.exists({ _id: { $ne: context.profile._id }, $or: [{ slug: requestedSlug }, { previousSlugs: requestedSlug, productSlug: { $nin: ["creator-profile", "professional-profile"] } }] });
        if (duplicate) return res.status(409).json({ success: false, message: `That profile link is already in use. Try ${await uniqueProfileSlug(profileInput.displayName || requestedSlug, context.profile._id)}.` });
        const theme = String(profileInput.theme || context.profile.theme || "clean");
        const legacyTheme = ["clean", "creator", "midnight", "studio", "professional", "business"].includes(theme) && theme === context.profile.theme;
        if (!allowedThemes[context.productSlug].includes(theme) && !legacyTheme) return res.status(400).json({ success: false, message: "Choose a template available for this profile package." });
        const themeColor = String(profileInput.themeColor || "#788879").toLowerCase();
        if (!allowedProfileColors.includes(themeColor)) return res.status(400).json({ success: false, message: "Choose one of the available profile colors." });
        profileInput.slug = requestedSlug;
        profileInput.theme = theme;
        profileInput.themeColor = themeColor;
        if (!String(profileInput.displayName || "").trim()) return res.status(400).json({ success: false, message: "Add a display name to your package profile before saving." });
        if (["creator-profile", "professional-profile"].includes(context.productSlug)) context.profile.previousSlugs = [];
        else {
            if (context.profile.slug !== requestedSlug && !context.profile.previousSlugs.includes(context.profile.slug)) context.profile.previousSlugs.push(context.profile.slug);
            context.profile.previousSlugs = context.profile.previousSlugs.slice(-20);
        }
        context.profile.slug = requestedSlug;
        context.profile.theme = theme;
        context.profile.language = String(profileInput.language || context.profile.language || "en").slice(0, 12);
        const storedProfileData = { ...profileInput };
        if (context.productSlug === "business-profile") for (const key of businessUserFields) delete storedProfileData[key];
        context.profile.data = storedProfileData;
        if (String(profileInput.displayName || profileInput.companyName || context.user.name || "").trim()) context.profile.status = "active";
        await context.profile.save();

        let company = context.company;
        const companyInput = safeObject(req.body?.company, companyFields);
        if (companyInput && Object.keys(companyInput).length && context.user.accountType === "business_owner" && context.productSlug === "business-profile") {
            if (companyInput.companyName !== undefined && !String(companyInput.companyName).trim()) return res.status(400).json({ success: false, message: "Company name cannot be empty." });
            const submittedCompanySlug = typeof companyInput.slug === "string" ? companyInput.slug.trim().toLowerCase() : "";
            let requestedCompanySlug = submittedCompanySlug || company.slug;
            if (companyInput.companyName && submittedCompanySlug === company.slug && String(companyInput.companyName).trim() !== company.companyName) requestedCompanySlug = await uniqueCompanySlug(companyInput.companyName, company._id);
            if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/.test(requestedCompanySlug) || requestedCompanySlug.length > 40) return res.status(400).json({ success: false, message: "Business URL must be 3–40 characters using lowercase letters, numbers, and hyphens." });
            if (["signin", "signup", "dashboard", "safety", "review", "profile", "digital", "payment", "admin", "products", "vehicle-profile", "car-sampark-tag"].includes(requestedCompanySlug)) return res.status(400).json({ success: false, message: "That business URL is reserved. Choose another slug." });
            if (await CompanyProfile.exists({ _id: { $ne: company._id }, $or: [{ slug: requestedCompanySlug }, { previousSlugs: requestedCompanySlug }] })) return res.status(409).json({ success: false, message: `That business URL is in use. Try ${await uniqueCompanySlug(companyInput.companyName || requestedCompanySlug, company._id)}.` });
            companyInput.slug = requestedCompanySlug;
            for (const key of ["coverImages", "services", "products", "gallery", "videos", "articles", "testimonials", "openingHours", "socialLinks", "customLinks", "ctas", "embeds", "faqs", "documents"]) if (companyInput[key] !== undefined && !Array.isArray(companyInput[key])) return res.status(400).json({ success: false, message: `${key} must be a list.` });
            for (const key of ["contact", "location"]) if (companyInput[key] !== undefined && (!companyInput[key] || typeof companyInput[key] !== "object" || Array.isArray(companyInput[key]))) return res.status(400).json({ success: false, message: `${key} must be a JSON object.` });
            const companyPhoneError = normalizePhonePair(companyInput.contact, "phone", "phoneCountryCode");
            if (companyPhoneError) return res.status(400).json({ success: false, message: companyPhoneError });
            if (company.slug !== requestedCompanySlug && !company.previousSlugs.includes(company.slug)) company.previousSlugs.push(company.slug);
            company.previousSlugs = company.previousSlugs.slice(-20);
            Object.assign(company, companyInput);
            await company.save();
        }
        if (context.productSlug === "business-profile") {
            const personalProfile = {};
            for (const key of businessUserFields) if (profileInput[key] !== undefined) personalProfile[key] = profileInput[key];
            if (Object.keys(personalProfile).length) {
                context.user.businessProfile = { ...(context.user.businessProfile || {}), ...personalProfile };
                await context.user.save();
            }
            if (context.profile.profileKind === "employee") await BusinessTeamMember.updateOne({ employeeUserId: context.user._id, companyId: context.profile.companyId }, { $set: { designation: String(profileInput.designation || "").trim().slice(0, 120) } });
        }
        return res.status(200).json({ success: true, message: "Profile saved.", data: { profile: context.profile, company } });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ success: false, message: "That profile link is already in use." });
        next(error);
    }
}

export async function uploadDigitalProfileMedia(req, res, next) {
    let writtenPath = "";
    try {
        const context = await loadOwnedContext(req, res);
        if (!context) return;
        if (!req.file) return res.status(400).json({ success: false, message: "Choose an image to upload." });
        const image = await sharp(req.file.buffer, { limitInputPixels: 40_000_000 }).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).webp({ quality: 82, effort: 4 }).toBuffer();
        await mkdir(mediaDirectory, { recursive: true });
        const filename = `${randomBytes(16).toString("hex")}.webp`;
        writtenPath = path.join(mediaDirectory, filename);
        await writeFile(writtenPath, image, { flag: "wx" });
        return res.status(201).json({ success: true, message: "Image uploaded and compressed.", data: { url: `/uploads/digital-profiles/${filename}` } });
    } catch (error) {
        if (writtenPath) await unlink(writtenPath).catch(() => {});
        if (/unsupported image format|Input buffer contains|pixel limit/i.test(error.message || "")) { error.statusCode = 400; error.message = "This image could not be processed. Choose a valid JPG, PNG, or WebP file."; }
        next(error);
    }
}

export async function uploadBusinessDocument(req, res, next) {
    let writtenPath = "";
    try {
        const context = await loadOwnedContext(req, res);
        if (!context) return;
        if (context.productSlug !== "business-profile" || context.user.accountType !== "business_owner") return res.status(403).json({ success: false, message: "Only the company owner can upload company documents." });
        if (!req.file) return res.status(400).json({ success: false, message: "Choose a document to upload." });
        const documentType = String(req.body?.documentType || "").trim();
        const label = String(req.body?.label || "").trim();
        if (!businessDocumentTypes.has(documentType)) return res.status(400).json({ success: false, message: "Choose a valid document type." });
        if (!label || label.length > 160) return res.status(400).json({ success: false, message: "Document label is required and must be 160 characters or fewer." });
        const extension = path.extname(path.basename(req.file.originalname || "")).toLowerCase();
        if (!businessDocumentMimeByExtension[extension] || businessDocumentMimeByExtension[extension] !== req.file.mimetype) return res.status(400).json({ success: false, message: "The document type does not match the uploaded file." });
        const bytes = req.file.buffer;
        const isPdf = extension === ".pdf" && bytes.subarray(0, 5).toString() === "%PDF-";
        const isPng = extension === ".png" && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
        const isJpeg = [".jpg", ".jpeg"].includes(extension) && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
        const isZipOffice = [".docx", ".pptx", ".xlsx"].includes(extension) && bytes[0] === 0x50 && bytes[1] === 0x4b;
        const isOleOffice = [".doc", ".ppt", ".xls"].includes(extension) && bytes.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
        if (!(isPdf || isPng || isJpeg || isZipOffice || isOleOffice)) return res.status(400).json({ success: false, message: "This file is not a valid document in the selected format." });
        await mkdir(businessDocumentDirectory, { recursive: true });
        const filename = `${randomBytes(16).toString("hex")}${extension}`;
        writtenPath = path.join(businessDocumentDirectory, filename);
        await writeFile(writtenPath, bytes, { flag: "wx" });
        const document = { documentType, label, fileName: path.basename(req.file.originalname).slice(0, 240), url: `/uploads/business-documents/${filename}` };
        context.company.documents.push(document);
        await context.company.save();
        return res.status(201).json({ success: true, message: "Company document uploaded.", data: { document } });
    } catch (error) {
        if (writtenPath) await unlink(writtenPath).catch(() => {});
        next(error);
    }
}

export async function uploadProfessionalResume(req, res, next) {
    let writtenPath = "";
    try {
        if (req.params.productSlug !== "professional-profile") return res.status(404).json({ success: false, message: "Resume upload is only available for Professional Profiles." });
        const context = await loadOwnedContext(req, res);
        if (!context) return;
        if (!req.file || req.file.mimetype !== "application/pdf" || req.file.buffer.subarray(0, 5).toString() !== "%PDF-") return res.status(400).json({ success: false, message: "Choose a valid PDF file for your resume." });
        await mkdir(mediaDirectory, { recursive: true });
        const filename = `${randomBytes(16).toString("hex")}.pdf`;
        writtenPath = path.join(mediaDirectory, filename);
        await writeFile(writtenPath, req.file.buffer, { flag: "wx" });
        return res.status(201).json({ success: true, message: "Resume PDF uploaded.", data: { url: `/uploads/digital-profiles/${filename}` } });
    } catch (error) {
        if (writtenPath) await unlink(writtenPath).catch(() => {});
        next(error);
    }
}

export async function getDigitalProfileInsights(req, res, next) {
    try {
        const context = await loadOwnedContext(req, res);
        if (!context) return;
        const period = ["week", "month", "year"].includes(req.query.period) ? req.query.period : "month";
        const end = new Date();
        const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()));
        const count = period === "week" ? 7 : period === "month" ? 30 : 12;
        const monthly = period === "year";
        if (monthly) { start.setUTCDate(1); start.setUTCMonth(start.getUTCMonth() - 11); } else start.setUTCDate(start.getUTCDate() - count + 1);
        const match = { profileId: context.profile._id, viewedAt: { $gte: start, $lte: end } };
        const eventMatch = { profileId: context.profile._id, occurredAt: { $gte: start, $lte: end } };
        const [views, events, countries] = await Promise.all([
            DigitalProfileScan.aggregate([{ $match: match }, { $group: { _id: { key: { $dateToString: { format: monthly ? "%Y-%m" : "%Y-%m-%d", date: "$viewedAt", timezone: "UTC" } }, source: "$source" }, count: { $sum: 1 }, visitors: { $addToSet: "$sessionId" } } }]),
            DigitalProfileEvent.aggregate([{ $match: eventMatch }, { $group: { _id: "$eventType", count: { $sum: 1 } } }]),
            DigitalProfileScan.aggregate([{ $match: match }, { $group: { _id: "$country", count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 10 }])
        ]);
        const chart = Array.from({ length: count }, (_, i) => {
            const date = new Date(start);
            if (monthly) date.setUTCMonth(start.getUTCMonth() + i); else date.setUTCDate(start.getUTCDate() + i);
            const key = monthly ? `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}` : `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
            const label = new Intl.DateTimeFormat("en-IN", monthly ? { month: "short", year: "2-digit", timeZone: "UTC" } : { day: "numeric", month: "short", timeZone: "UTC" }).format(date);
            const entries = views.filter((row) => row._id.key === key);
            return { key, label, views: entries.reduce((sum, row) => sum + row.count, 0), qr: entries.filter((row) => row._id.source === "qr").reduce((sum, row) => sum + row.count, 0), nfc: entries.filter((row) => row._id.source === "nfc").reduce((sum, row) => sum + row.count, 0) };
        });
        const eventCounts = Object.fromEntries(events.map((event) => [event._id, event.count]));
        const uniqueVisitors = new Set(views.flatMap((row) => row.visitors.filter(Boolean))).size;
        return res.status(200).json({ success: true, data: { period, totals: { views: views.reduce((sum, row) => sum + row.count, 0), uniqueVisitors, saves: eventCounts.save || 0, vcardDownloads: eventCounts.vcard_download || 0, linkClicks: eventCounts.link_click || 0, ctaClicks: eventCounts.cta_click || 0, leads: eventCounts.lead || 0 }, countries: countries.map((item) => ({ name: item._id || "Unknown", count: item.count })), chart } });
    } catch (error) { next(error); }
}

export async function getBusinessTeam(req, res, next) {
    try {
        const owner = await User.findById(req.user.id).select("accountType");
        if (owner?.accountType !== "business_owner") return res.status(403).json({ success: false, message: "Only the business owner can manage team members." });
        const order = await getOwnedProductOrder(req.user.id, "business-profile");
        if (!order) return res.status(403).json({ success: false, message: "An active Business Profile subscription is required." });
        const { company } = await getOrCreateProfile(owner, order, "business-profile");
        const members = await BusinessTeamMember.find({ ownerUserId: req.user.id, companyId: company._id }).populate("employeeUserId", "name email isActive").populate("profileId", "slug status data").sort({ createdAt: -1 });
        const output = await Promise.all(members.map(async (member) => {
            const memberData = member.toObject();
            const [memberOrder, subscription] = await Promise.all([
                Order.findOne({ userId: member.employeeUserId?._id, packageId: order.packageId }).sort({ createdAt: -1 }).select("_id orderNumber"),
                Subscription.findOne({ userId: req.user.id, beneficiaryUserId: member.employeeUserId?._id, status: { $in: ["active", "authenticated", "created", "past_due", "halted", "paused"] } }).sort({ createdAt: -1 }).populate("planId", "recurringPrice billingInterval")
            ]);
            return { ...memberData, subscription: subscription ? { id: subscription._id, status: subscription.status, cancelAtPeriodEnd: subscription.cancelAtPeriodEnd, currentPeriodEnd: subscription.currentPeriodEnd, price: subscription.planId?.recurringPrice || 99, interval: subscription.planId?.billingInterval || "monthly" } : null, orderId: memberOrder?._id };
        }));
        return res.status(200).json({ success: true, data: { company, members: output } });
    } catch (error) { next(error); }
}

export async function createBusinessTeamMember(req, res, next) {
    try {
        const owner = await User.findById(req.user.id).select("accountType");
        if (owner?.accountType !== "business_owner") return res.status(403).json({ success: false, message: "Only the business owner can create team accounts." });
        const ownerOrder = await getOwnedProductOrder(req.user.id, "business-profile");
        if (!ownerOrder) return res.status(403).json({ success: false, message: "An active Business Profile subscription is required." });
        const { name, email, password, designation = "" } = req.body || {};
        if (typeof name !== "string" || !name.trim() || typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return res.status(400).json({ success: false, message: "Enter the employee’s name and a valid email address." });
        if (typeof password !== "string" || password.length < 10) return res.status(400).json({ success: false, message: "Set an initial password with at least 10 characters. The employee can change it after signing in." });
        const normalizedEmail = email.trim().toLowerCase();
        if (await User.existsByEmail(normalizedEmail)) return res.status(409).json({ success: false, message: "An account with this email already exists." });
        const company = await ensureCompany(await User.findById(req.user.id).select("name accountType"), ownerOrder);
        const employee = await User.create({ name: name.trim(), email: normalizedEmail, password: await bcrypt.hash(password, 12), accountType: "business_employee", parentBusinessOwnerId: req.user.id, isActive: false });
        const member = await BusinessTeamMember.create({ ownerUserId: req.user.id, employeeUserId: employee._id, companyId: company._id, designation: String(designation).trim().slice(0, 120), createdBy: req.user.id, status: "pending_payment" });
        return res.status(201).json({ success: true, message: "Employee login created. Start their ₹99/month profile subscription to activate dashboard access.", data: { id: member._id, employee: { id: employee._id, name: employee.name, email: employee.email }, status: member.status } });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ success: false, message: "An account or team entry with this email already exists." });
        next(error);
    }
}

export async function setBusinessTeamMemberStatus(req, res, next) {
    try {
        const member = await BusinessTeamMember.findOne({ _id: req.params.memberId, ownerUserId: req.user.id });
        if (!member) return res.status(404).json({ success: false, message: "Team member was not found." });
        const suspended = req.body?.status === "suspended";
        if (!suspended && req.body?.status !== "active") return res.status(400).json({ success: false, message: "Choose active or suspended." });
        if (!suspended && !(await getOwnedProductOrder(member.employeeUserId, "business-profile"))) return res.status(409).json({ success: false, message: "Purchase this employee’s subscription before activating their account." });
        member.status = suspended ? "suspended" : "active";
        await member.save();
        await User.findByIdAndUpdate(member.employeeUserId, { $set: { isActive: !suspended } });
        return res.status(200).json({ success: true, message: suspended ? "Team member access suspended." : "Team member access restored." });
    } catch (error) { next(error); }
}

function getCountry(req) {
    return String(req.get("cf-ipcountry") || req.get("x-vercel-ip-country") || "Unknown").slice(0, 80);
}

function getCity(req) {
    const rawCity = req.get("cf-ipcity") || req.get("x-vercel-ip-city") || req.get("x-appengine-city") || "Unknown";
    try { return decodeURIComponent(String(rawCity)).replaceAll("+", " ").trim().slice(0, 100) || "Unknown"; }
    catch { return String(rawCity).replaceAll("+", " ").trim().slice(0, 100) || "Unknown"; }
}

function getDevice(req) {
    const ua = req.get("user-agent") || "";
    return /ipad|tablet/i.test(ua) ? "tablet" : /mobile|android|iphone|ipod/i.test(ua) ? "mobile" : ua ? "desktop" : "unknown";
}

async function getAvailablePublicProfile(slug) {
    const requestedSlug = String(slug || "").toLowerCase();
    const profile = await DigitalProfile.findOne({ slug: requestedSlug, publicEnabled: true })
        || await DigitalProfile.findOne({ previousSlugs: requestedSlug, productSlug: { $nin: ["creator-profile", "professional-profile"] }, publicEnabled: true });
    if (!profile) return { profile: null, ended: false };
    if (profile.status !== "active") return { profile: null, ended: false };
    const [order, user] = await Promise.all([Order.findById(profile.orderId).select("_id"), User.findById(profile.userId).select("name profilePhoto businessProfile isActive")]);
    if (!order || !user?.isActive || !(await getOwnedProductOrder(profile.userId, profile.productSlug))) return { profile, ended: true };
    if (profile.profileKind === "employee" && !(await BusinessTeamMember.exists({ employeeUserId: profile.userId, status: "active" }))) return { profile, ended: true };
    const company = profile.companyId ? await CompanyProfile.findById(profile.companyId) : null;
    return { profile, user, company, ended: false };
}

export async function getPublicDigitalProfile(req, res, next) {
    try {
        const { profile, user, company, ended } = await getAvailablePublicProfile(req.params.slug);
        if (req.params.businessSlug && (!company || ![company.slug, ...(company.previousSlugs || [])].includes(String(req.params.businessSlug).toLowerCase()))) return res.status(404).json({ success: false, message: "This profile is unavailable." });
        if (ended) return res.status(200).json({ success: true, data: { state: "subscription_ended" } });
        if (!profile || !user) return res.status(404).json({ success: false, message: "This profile is unavailable." });
        const source = req.query.source === "nfc" ? "nfc" : req.query.source === "qr" ? "qr" : "link";
        const sessionId = String(req.query.sessionId || "").slice(0, 100);
        await DigitalProfileScan.create({ profileId: profile._id, userId: profile.userId, source, sessionId, country: getCountry(req), city: getCity(req), deviceType: getDevice(req) });
        const profileData = profile.productSlug === "business-profile" ? { ...(profile.data || {}), ...(user.businessProfile || {}), slug: profile.slug } : profile.data;
        const teamRecords = company ? await BusinessTeamMember.find({ companyId: company._id, status: "active" }).populate("employeeUserId", "businessProfile").populate("profileId", "slug status") : [];
        const publicTeam = teamRecords.filter((member) => member.profileId?.status === "active" && member.employeeUserId?.businessProfile).map((member) => ({ displayName: member.employeeUserId.businessProfile.displayName || "Team member", designation: member.designation || member.employeeUserId.businessProfile.designation || "", profilePhoto: member.employeeUserId.businessProfile.profilePhoto || "", slug: member.profileId.slug }));
        return res.status(200).json({ success: true, data: { state: "active", profile: { slug: profile.slug, productSlug: profile.productSlug, profileKind: profile.profileKind, theme: profile.theme, language: profile.language, data: profileData }, company, companyMembers: publicTeam } });
    } catch (error) { next(error); }
}

export async function trackPublicDigitalProfileEvent(req, res, next) {
    try {
        const { profile, ended } = await getAvailablePublicProfile(req.params.slug);
        if (ended) return res.status(410).json({ success: false, message: "This profile is no longer active." });
        if (!profile) return res.status(404).json({ success: false, message: "This profile is unavailable." });
        const eventType = String(req.body?.eventType || "");
        if (!["link_click", "cta_click", "vcard_download", "save"].includes(eventType)) return res.status(400).json({ success: false, message: "Choose a valid profile action." });
        await DigitalProfileEvent.create({ profileId: profile._id, userId: profile.userId, eventType, eventKey: String(req.body?.eventKey || "").slice(0, 160), sessionId: String(req.body?.sessionId || "").slice(0, 100), country: getCountry(req), city: getCity(req) });
        return res.status(200).json({ success: true });
    } catch (error) { next(error); }
}

export async function captureDigitalProfileLead(req, res, next) {
    try {
        const { profile, ended } = await getAvailablePublicProfile(req.params.slug);
        if (ended) return res.status(410).json({ success: false, message: "This profile is no longer active." });
        if (!profile) return res.status(404).json({ success: false, message: "This profile is unavailable." });
        const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
        const phone = typeof req.body?.phone === "string" ? req.body.phone.replace(/\D/g, "") : "";
        const phoneCountryCode = `+${String(req.body?.phoneCountryCode || "+91").replace(/\D/g, "")}`;
        const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
        const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
        if (!name || !/^\d{4,15}$/.test(phone) || !/^\+\d{1,4}$/.test(phoneCountryCode) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !message) return res.status(400).json({ success: false, message: "Enter your name, a valid phone number and country code, email, and message." });
        const captcha = await verifyTurnstileToken(req.body?.turnstileToken, req.ip);
        if (!captcha.configured) return res.status(503).json({ success: false, message: "Human verification is not configured on this server." });
        if (captcha.unavailable) return res.status(503).json({ success: false, message: "Human verification is temporarily unavailable. Please try again." });
        if (!captcha.success) return res.status(400).json({ success: false, message: "Please complete the human verification check and try again." });
        await DigitalProfileLead.create({ profileId: profile._id, userId: profile.userId, name: name.slice(0, 120), phone: phone.slice(0, 30), phoneCountryCode, email: email.slice(0, 254), message: message.slice(0, 2000), leadType: 1, country: getCountry(req) });
        await DigitalProfileEvent.create({ profileId: profile._id, userId: profile.userId, eventType: "lead", country: getCountry(req), city: getCity(req) });
        return res.status(201).json({ success: true, message: "Thanks — your message has been sent." });
    } catch (error) { next(error); }
}
