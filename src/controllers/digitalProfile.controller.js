import bcrypt from "bcryptjs";
import mongoose from "mongoose";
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
import { isHoneypotTriggered } from "../middlewares/security.middleware.js";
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
    "serviceAreas", "mapEmbed", "mapUrl", "directionsUrl",
    "slug", "themeColor", "experience", "education", "skills", "certifications", "resumeUrl", "resumeFileName", "portfolio", "niche", "audience", "collaborationEmail", "companyName",
    "designation", "dateOfBirth", "gender", "medicalInfo", "featuredContent", "vcardEnabled", "creatorPlatform", "creatorHandle", "appleMusicUrl", "builderConfig",
    "professionCategory", "lawyerProfile", "panditProfile", "doctorProfile", "photographerProfile", "interiorDesignerProfile", "architectProfile", "makeupArtistProfile", "physiotherapistProfile", "licAgentProfile", "dentistProfile", "engineerProfile", "financialAdvisorProfile", "insuranceAgentProfile", "astrologerProfile", "graphicDesignerProfile"
]);
const professionalCategoryIds = new Set(["lawyer", "doctor", "physiotherapist", "makeup-artist", "pandit", "photographer", "lic-agent", "interior-designer", "dentist", "engineer", "architect", "financial-advisor", "insurance-agent", "astrologer", "graphic-designer"]);
const lawyerProfileFields = new Set(["professionalTitle", "barCouncil", "barCouncilOther", "enrollmentNumber", "yearsOfExperience", "practiceType", "chamberName", "practiceAreas", "specialization", "courtsPracticedIn", "legalServices", "consultationTypes", "officeAddress", "officeTimings", "consultationFee", "appointmentRequired", "appointmentLink", "achievements", "publications", "languages"]);
const lawyerRepeaterFields = {
    legalServices: new Set(["name", "description", "fee"]),
    officeTimings: new Set(["day", "opensAt", "closesAt"]),
    achievements: new Set(["title", "issuer", "year"]),
    publications: new Set(["title", "publisher", "url"])
};
const panditProfileFields = new Set(["professionalTitle", "yearsOfExperience", "tradition", "specializations", "languages", "aboutPandit", "services", "bookingTypes", "advanceBooking", "availableDays", "serviceLocations", "bookingContactPhone", "bookingContactPhoneCountryCode", "bookingLink", "educationTraining", "institution", "yearsOfPractice", "specialRituals", "certificates", "pujaPhotos", "eventVideos", "workPhotos"]);
const panditRepeaterFields = {
    serviceLocations: new Set(["location"]),
    specialRituals: new Set(["name", "description"]),
    certificates: new Set(["name", "fileName", "url"]),
    pujaPhotos: new Set(["title", "image"]),
    eventVideos: new Set(["title", "url"]),
    workPhotos: new Set(["title", "image"])
};
const doctorProfileFields = new Set(["medicalTitle", "specialization", "qualifications", "registrationNumber", "registrationCouncil", "experience", "treatments", "serviceTypes", "consultationFee", "conditionsTreated", "clinicName", "clinicAddress", "clinicImages", "workingDays", "workingHours", "emergencyAvailable", "appointmentTypes", "bookingUrl", "whatsAppBookingPhone", "whatsAppBookingPhoneCountryCode", "appointmentDuration", "awards", "researchPublications", "memberships"]);
const doctorRepeaterFields = {
    qualifications: new Set(["degree", "institution", "year"]),
    treatments: new Set(["name", "description"]),
    clinicImages: new Set(["title", "image"]),
    workingHours: new Set(["day", "opensAt", "closesAt"]),
    awards: new Set(["title", "organization", "year"]),
    researchPublications: new Set(["title", "journal", "url"]),
    memberships: new Set(["organization", "membershipNumber", "year"])
};
const photographerProfileFields = new Set(["photographyTypes", "experience", "studioName", "styles", "equipment", "about", "services", "projects", "packages", "advanceBooking", "availableLocations", "bookingContactPhone", "bookingContactPhoneCountryCode", "bookingLink"]);
const photographerRepeaterFields = {
    services: new Set(["serviceName", "description", "startingPrice", "duration", "deliverables", "serviceImage"]),
    projects: new Set(["category", "projectName", "description", "images", "videoUrl", "projectDate"]),
    packages: new Set(["packageName", "packagePrice", "features", "duration", "packageImage"]),
    availableLocations: new Set(["location"])
};
const interiorDesignerProfileFields = new Set(["designation", "experience", "studioName", "specializations", "styles", "qualifications", "services", "projects", "processSteps", "estimatedTimeline", "consultationAvailable", "studioAddress", "consultationFee", "enquiryTypes", "quotationLink", "whatsAppPhone", "whatsAppPhoneCountryCode"]);
const interiorDesignerRepeaterFields = {
    qualifications: new Set(["qualification", "institution", "year"]),
    services: new Set(["serviceName", "description", "startingPrice", "pricingUnit", "serviceImage", "serviceFeatures"]),
    projects: new Set(["projectName", "category", "location", "projectArea", "projectBudget", "description", "beforeImages", "afterImages", "videoUrl"]),
    processSteps: new Set(["step", "description"])
};
const architectProfileFields = new Set(["designation", "firmName", "experience", "registrationNumber", "designPhilosophy", "profilePhoto", "services", "projects", "degree", "university", "graduationYear", "professionalRegistration", "certificates", "processSteps", "timeline", "consultationAvailable", "consultationFee", "bookingLink"]);
const architectRepeaterFields = {
    services: new Set(["serviceName", "description", "categories", "startingPrice", "pricingUnit", "serviceImage"]),
    projects: new Set(["projectName", "category", "location", "projectArea", "projectBudget", "description", "images", "completionDate"]),
    certificates: new Set(["name", "fileName", "url"])
};
const makeupArtistProfileFields = new Set(["designation", "studioName", "experience", "specializations", "styles", "profilePhoto", "about", "services", "projects", "packages", "bookingTypes", "advanceBooking", "availableLocations", "bookingContactPhone", "bookingContactPhoneCountryCode", "bookingLink", "workingDays"]);
const makeupArtistRepeaterFields = {
    services: new Set(["serviceName", "description", "makeupType", "startingPrice", "duration", "durationUnit", "serviceImage"]),
    projects: new Set(["projectName", "category", "clientName", "images", "videoUrl", "projectDate"]),
    packages: new Set(["packageName", "price", "features", "includedServices", "packageImage"])
};
const physiotherapistProfileFields = new Set(["fullName", "designation", "experience", "specializations", "profilePhoto", "about", "treatments", "clinicName", "clinicAddress", "clinicImages", "workingDays", "workingHours", "homeVisitAvailable", "degree", "university", "specialCertifications", "graduationYear", "certificates", "appointmentTypes", "bookingLink", "whatsAppPhone", "whatsAppPhoneCountryCode", "consultationFee"]);
const physiotherapistRepeaterFields = {
    treatments: new Set(["name", "description", "categories", "sessionDuration", "sessionFee", "image"]),
    clinicImages: new Set(["title", "image"]),
    workingHours: new Set(["day", "opensAt", "closesAt"]),
    certificates: new Set(["name", "fileName", "url"])
};
const licAgentProfileFields = new Set(["agentName", "designation", "agentCode", "experience", "branchName", "profilePhoto", "about", "plans", "services", "achievements", "officeAddress", "whatsAppPhone", "whatsAppPhoneCountryCode", "appointmentLink", "workingDays"]);
const licAgentRepeaterFields = {
    plans: new Set(["name", "category", "description", "minimumPremium", "premiumFrequency", "benefits", "image"]),
    services: new Set(["name", "description", "types", "onlineAssistance", "homeVisit"]),
    achievements: new Set(["title", "description", "year", "image"])
};
const dentistProfileFields = new Set(["doctorName", "designation", "specializations", "experience", "registrationNumber", "profilePhoto", "about", "treatments", "clinicName", "address", "clinicImages", "workingDays", "workingHours", "emergencyAvailable", "degree", "additionalQualifications", "university", "graduationYear", "registrationCouncil", "certificates", "appointmentTypes", "bookingLink", "consultationFee", "whatsAppPhone", "whatsAppPhoneCountryCode"]);
const dentistRepeaterFields = {
    treatments: new Set(["name", "description", "category", "fee", "duration", "image"]),
    clinicImages: new Set(["title", "image"]),
    workingHours: new Set(["day", "opensAt", "closesAt"]),
    certificates: new Set(["name", "fileName", "url"])
};
const engineerProfileFields = new Set(["fullName", "engineeringField", "designation", "experience", "companyName", "profilePhoto", "about", "specializations", "technicalSkills", "industryExpertise", "softwareTools", "languages", "services", "projects", "degree", "branch", "university", "passingYear", "certifications"]);
const engineerRepeaterFields = {
    services: new Set(["name", "description", "category", "startingPrice", "pricingUnit", "image"]),
    projects: new Set(["name", "type", "location", "budget", "description", "images", "completionDate"])
};
const financialAdvisorProfileFields = new Set(["fullName", "designation", "experience", "firmName", "profilePhoto", "about", "services", "expertise", "clientCategories", "riskProfiles", "advisoryType", "languages", "qualifications", "certificationName", "registrationNumber", "issuingAuthority", "certificates", "insights"]);
const financialAdvisorRepeaterFields = {
    services: new Set(["name", "description", "categories", "consultationFee", "serviceTypes", "image"]),
    certificates: new Set(["name", "fileName", "url"]),
    insights: new Set(["title", "description", "image", "link", "publicationDate"])
};
const insuranceAgentProfileFields = new Set(["fullName", "designation", "agencyName", "experience", "agentRegistrationNumber", "profilePhoto", "about", "products", "services", "insuranceCompany", "companyLogo", "branchName", "officeAddress", "website", "achievements", "whatsAppPhone", "whatsAppPhoneCountryCode", "contactNumber", "contactNumberCountryCode", "appointmentLink", "workingDays"]);
const insuranceAgentRepeaterFields = {
    products: new Set(["productName", "insuranceCategory", "companyName", "description", "coverageAmount", "premiumAmount", "premiumFrequency", "benefits", "image"]),
    services: new Set(["name", "description", "categories", "onlineAssistance", "homeVisit", "image"]),
    achievements: new Set(["title", "description", "year", "image"])
};
const astrologerProfileFields = new Set(["fullName", "designation", "experience", "astrologyTradition", "languages", "profilePhoto", "about", "services", "specializations", "expertiseDescription", "consultationTopics", "astrologyTools", "consultationPackages", "bookingTypes", "availableDays", "workingHours", "appointmentLink", "whatsAppPhone", "whatsAppPhoneCountryCode", "officeAddress", "testimonials"]);
const astrologerRepeaterFields = {
    services: new Set(["name", "description", "categories", "duration", "durationUnit", "consultationFee", "image"]),
    workingHours: new Set(["day", "opensAt", "closesAt"]),
    consultationPackages: new Set(["name", "price", "duration", "durationUnit", "features", "consultationModes", "image"]),
    testimonials: new Set(["clientName", "review", "rating", "reviewDate", "clientPhoto"])
};
const graphicDesignerProfileFields = new Set(["fullName", "designation", "studioName", "experience", "designStyles", "profilePhoto", "about", "services", "projects", "designSkills", "softwareTools", "specializations", "experienceLevel", "certifications", "packages", "whatsAppPhone", "whatsAppPhoneCountryCode", "email", "website", "projectEnquiryLink", "workingDays"]);
const graphicDesignerRepeaterFields = {
    services: new Set(["name", "description", "categories", "startingPrice", "deliveryTime", "deliveryUnit", "image"]),
    projects: new Set(["name", "category", "clientName", "description", "images", "videoUrl", "projectDate", "projectLink"]),
    packages: new Set(["name", "price", "features", "revisions", "deliveryTime", "deliveryUnit", "image"])
};
const companyFields = new Set([
    "companyName", "slug", "logo", "coverImages", "tagline", "about", "description", "services", "products", "gallery", "videos", "articles", "testimonials", "contact",
    "location", "serviceAreas", "mapEmbed", "mapUrl", "directionsUrl", "openingHours", "socialLinks", "customLinks", "ctas", "bookingUrl", "embeds", "faqs", "documents", "theme",
    "themeLocked", "leaverRedirectEnabled"
]);
const LOCKED_DESIGN_BUILDER_KEYS = [
    "template", "headerStyle", "paletteId", "mode", "customColors",
    "fontPairing", "corners", "coverTint", "ctaPosition",
    "mainLinksLayout", "socialLayout", "showCover"
];
function extractLockedDesign(profileData = {}, theme = "clean") {
    const srcBuilder = profileData?.builderConfig && typeof profileData.builderConfig === "object"
        ? profileData.builderConfig
        : {};
    const builderStyle = {};
    for (const key of LOCKED_DESIGN_BUILDER_KEYS) {
        if (srcBuilder[key] !== undefined) builderStyle[key] = srcBuilder[key];
    }
    return {
        theme: String(theme || profileData?.theme || "clean"),
        themeColor: String(profileData?.themeColor || "#788879"),
        coverPhoto: String(profileData?.coverPhoto || ""),
        builderStyle,
    };
}
function applyLockedDesignToData(profileData = {}, lockedDesign = null) {
    if (!lockedDesign || typeof lockedDesign !== "object") return profileData;
    const base = { ...(profileData || {}) };
    if (lockedDesign.theme) base.theme = lockedDesign.theme;
    if (lockedDesign.themeColor) base.themeColor = lockedDesign.themeColor;
    if (lockedDesign.coverPhoto) base.coverPhoto = lockedDesign.coverPhoto;
    if (lockedDesign.builderStyle && typeof lockedDesign.builderStyle === "object") {
        const currentBuilder = base.builderConfig && typeof base.builderConfig === "object"
            ? { ...base.builderConfig }
            : {};
        for (const key of LOCKED_DESIGN_BUILDER_KEYS) {
            if (lockedDesign.builderStyle[key] !== undefined) {
                currentBuilder[key] = lockedDesign.builderStyle[key];
            }
        }
        base.builderConfig = currentBuilder;
    }
    return base;
}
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

function sanitizeLawyerProfile(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    const profile = safeObject(input, lawyerProfileFields, 50000);
    if (!profile) return null;
    for (const key of ["practiceAreas", "courtsPracticedIn", "consultationTypes", "languages"]) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 30 || profile[key].some((value) => typeof value !== "string" || value.length > 120)) return null;
    }
    for (const [key, allowedFields] of Object.entries(lawyerRepeaterFields)) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 80) return null;
        if (profile[key].some((item) => !item || typeof item !== "object" || Array.isArray(item))) return null;
        const items = profile[key].map((item) => safeObject(item, allowedFields, 8000));
        if (items.some((item) => !item)) return null;
        profile[key] = items;
    }
    if (profile.appointmentRequired !== undefined && typeof profile.appointmentRequired !== "boolean") return null;
    return profile;
}

function sanitizePanditProfile(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    const profile = safeObject(input, panditProfileFields, 80000);
    if (!profile) return null;
    for (const key of ["specializations", "languages", "bookingTypes", "availableDays"]) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 30 || profile[key].some((value) => typeof value !== "string" || value.length > 120)) return null;
    }
    if (profile.services !== undefined) {
        const allowed = new Set(["pujaName", "description", "duration", "price", "image", "requiredSamagri"]);
        if (!Array.isArray(profile.services) || profile.services.length > 80 || profile.services.some((item) => !item || typeof item !== "object" || Array.isArray(item))) return null;
        const services = profile.services.map((item) => safeObject(item, allowed, 12000));
        if (services.some((item) => !item)) return null;
        for (const service of services) {
            if (service.requiredSamagri !== undefined && (!Array.isArray(service.requiredSamagri) || service.requiredSamagri.length > 60 || service.requiredSamagri.some((value) => typeof value !== "string" || value.length > 180))) return null;
        }
        profile.services = services;
    }
    for (const [key, allowedFields] of Object.entries(panditRepeaterFields)) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 80 || profile[key].some((item) => !item || typeof item !== "object" || Array.isArray(item))) return null;
        const items = profile[key].map((item) => safeObject(item, allowedFields, 8000));
        if (items.some((item) => !item)) return null;
        profile[key] = items;
    }
    if (profile.advanceBooking !== undefined && typeof profile.advanceBooking !== "boolean") return null;
    return profile;
}

function sanitizeDoctorProfile(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    const profile = safeObject(input, doctorProfileFields, 80000);
    if (!profile) return null;
    for (const key of ["serviceTypes", "conditionsTreated", "workingDays", "appointmentTypes"]) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 30 || profile[key].some((value) => typeof value !== "string" || value.length > 120)) return null;
    }
    for (const [key, allowedFields] of Object.entries(doctorRepeaterFields)) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 80 || profile[key].some((item) => !item || typeof item !== "object" || Array.isArray(item))) return null;
        const items = profile[key].map((item) => safeObject(item, allowedFields, 10000));
        if (items.some((item) => !item)) return null;
        profile[key] = items;
    }
    if (profile.emergencyAvailable !== undefined && typeof profile.emergencyAvailable !== "boolean") return null;
    return profile;
}

function sanitizePhotographerProfile(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    const profile = safeObject(input, photographerProfileFields, 100000);
    if (!profile) return null;
    for (const key of ["photographyTypes", "styles", "equipment"]) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 60 || profile[key].some((value) => typeof value !== "string" || value.length > 180)) return null;
    }
    for (const [key, allowedFields] of Object.entries(photographerRepeaterFields)) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 80 || profile[key].some((item) => !item || typeof item !== "object" || Array.isArray(item))) return null;
        const items = profile[key].map((item) => safeObject(item, allowedFields, 16000));
        if (items.some((item) => !item)) return null;
        for (const item of items) {
            const listFields = key === "services" ? ["deliverables"] : key === "packages" ? ["features"] : key === "projects" ? ["images"] : [];
            for (const listField of listFields) {
                if (item[listField] === undefined) continue;
                if (!Array.isArray(item[listField]) || item[listField].length > 80) return null;
                if (listField === "images") {
                    const images = item.images.map((image) => safeObject(image, new Set(["title", "image"]), 8000));
                    if (images.some((image) => !image)) return null;
                    item.images = images;
                } else if (item[listField].some((value) => typeof value !== "string" || value.length > 240)) return null;
            }
        }
        profile[key] = items;
    }
    if (profile.advanceBooking !== undefined && typeof profile.advanceBooking !== "boolean") return null;
    return profile;
}

function sanitizeInteriorDesignerProfile(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    const profile = safeObject(input, interiorDesignerProfileFields, 100000);
    if (!profile) return null;
    for (const key of ["specializations", "styles", "enquiryTypes"]) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 40 || profile[key].some((value) => typeof value !== "string" || value.length > 180)) return null;
    }
    for (const [key, allowedFields] of Object.entries(interiorDesignerRepeaterFields)) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 80 || profile[key].some((item) => !item || typeof item !== "object" || Array.isArray(item))) return null;
        const items = profile[key].map((item) => safeObject(item, allowedFields, 18000));
        if (items.some((item) => !item)) return null;
        for (const item of items) {
            if (key === "services" && item.serviceFeatures !== undefined && (!Array.isArray(item.serviceFeatures) || item.serviceFeatures.length > 80 || item.serviceFeatures.some((value) => typeof value !== "string" || value.length > 240))) return null;
            if (key === "projects") {
                for (const galleryKey of ["beforeImages", "afterImages"]) {
                    if (item[galleryKey] === undefined) continue;
                    if (!Array.isArray(item[galleryKey]) || item[galleryKey].length > 80) return null;
                    const images = item[galleryKey].map((image) => safeObject(image, new Set(["title", "image"]), 8000));
                    if (images.some((image) => !image)) return null;
                    item[galleryKey] = images;
                }
            }
        }
        profile[key] = items;
    }
    if (profile.consultationAvailable !== undefined && typeof profile.consultationAvailable !== "boolean") return null;
    return profile;
}

function sanitizeArchitectProfile(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    const profile = safeObject(input, architectProfileFields, 100000);
    if (!profile) return null;
    if (profile.processSteps !== undefined && (!Array.isArray(profile.processSteps) || profile.processSteps.length > 60 || profile.processSteps.some((value) => typeof value !== "string" || value.length > 240))) return null;
    for (const [key, allowedFields] of Object.entries(architectRepeaterFields)) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 80 || profile[key].some((item) => !item || typeof item !== "object" || Array.isArray(item))) return null;
        const items = profile[key].map((item) => safeObject(item, allowedFields, 18000));
        if (items.some((item) => !item)) return null;
        for (const item of items) {
            if (key === "services" && item.categories !== undefined && (!Array.isArray(item.categories) || item.categories.length > 40 || item.categories.some((value) => typeof value !== "string" || value.length > 180))) return null;
            if (key === "projects" && item.images !== undefined) {
                if (!Array.isArray(item.images) || item.images.length > 80) return null;
                const images = item.images.map((image) => safeObject(image, new Set(["title", "image"]), 8000));
                if (images.some((image) => !image)) return null;
                item.images = images;
            }
        }
        profile[key] = items;
    }
    if (profile.consultationAvailable !== undefined && typeof profile.consultationAvailable !== "boolean") return null;
    return profile;
}

function sanitizeMakeupArtistProfile(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    const profile = safeObject(input, makeupArtistProfileFields, 100000);
    if (!profile) return null;
    for (const key of ["specializations", "styles", "bookingTypes", "availableLocations", "workingDays"]) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 60 || profile[key].some((value) => typeof value !== "string" || value.length > 180)) return null;
    }
    for (const [key, allowedFields] of Object.entries(makeupArtistRepeaterFields)) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 80 || profile[key].some((item) => !item || typeof item !== "object" || Array.isArray(item))) return null;
        const items = profile[key].map((item) => safeObject(item, allowedFields, 18000));
        if (items.some((item) => !item)) return null;
        for (const item of items) {
            if (key === "packages") {
                for (const listField of ["features", "includedServices"]) {
                    if (item[listField] !== undefined && (!Array.isArray(item[listField]) || item[listField].length > 60 || item[listField].some((value) => typeof value !== "string" || value.length > 180))) return null;
                }
            }
            if (key === "projects" && item.images !== undefined) {
                if (!Array.isArray(item.images) || item.images.length > 80) return null;
                const images = item.images.map((image) => safeObject(image, new Set(["title", "image"]), 8000));
                if (images.some((image) => !image)) return null;
                item.images = images;
            }
        }
        profile[key] = items;
    }
    if (profile.advanceBooking !== undefined && typeof profile.advanceBooking !== "boolean") return null;
    return profile;
}

function sanitizePhysiotherapistProfile(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    const profile = safeObject(input, physiotherapistProfileFields, 100000);
    if (!profile) return null;
    for (const key of ["specializations", "workingDays", "specialCertifications", "appointmentTypes"]) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 60 || profile[key].some((value) => typeof value !== "string" || value.length > 180)) return null;
    }
    for (const [key, allowedFields] of Object.entries(physiotherapistRepeaterFields)) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 80 || profile[key].some((item) => !item || typeof item !== "object" || Array.isArray(item))) return null;
        const items = profile[key].map((item) => safeObject(item, allowedFields, 16000));
        if (items.some((item) => !item)) return null;
        if (key === "treatments") {
            for (const treatment of items) {
                if (treatment.categories !== undefined && (!Array.isArray(treatment.categories) || treatment.categories.length > 40 || treatment.categories.some((value) => typeof value !== "string" || value.length > 180))) return null;
            }
        }
        profile[key] = items;
    }
    if (profile.homeVisitAvailable !== undefined && typeof profile.homeVisitAvailable !== "boolean") return null;
    return profile;
}

function sanitizeLICAgentProfile(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    const profile = safeObject(input, licAgentProfileFields, 100000);
    if (!profile) return null;
    for (const key of ["workingDays"]) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 30 || profile[key].some((value) => typeof value !== "string" || value.length > 120)) return null;
    }
    for (const [key, allowedFields] of Object.entries(licAgentRepeaterFields)) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 80 || profile[key].some((item) => !item || typeof item !== "object" || Array.isArray(item))) return null;
        const items = profile[key].map((item) => safeObject(item, allowedFields, 16000));
        if (items.some((item) => !item)) return null;
        for (const item of items) {
            if (key === "plans" && item.benefits !== undefined && (!Array.isArray(item.benefits) || item.benefits.length > 80 || item.benefits.some((value) => typeof value !== "string" || value.length > 240))) return null;
            if (key === "services" && item.types !== undefined && (!Array.isArray(item.types) || item.types.length > 40 || item.types.some((value) => typeof value !== "string" || value.length > 180))) return null;
            if (key === "services") {
                for (const flag of ["onlineAssistance", "homeVisit"]) if (item[flag] !== undefined && typeof item[flag] !== "boolean") return null;
            }
        }
        profile[key] = items;
    }
    return profile;
}

function sanitizeDentistProfile(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    const profile = safeObject(input, dentistProfileFields, 100000);
    if (!profile) return null;
    for (const key of ["specializations", "workingDays", "additionalQualifications", "appointmentTypes"]) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 60 || profile[key].some((value) => typeof value !== "string" || value.length > 180)) return null;
    }
    for (const [key, allowedFields] of Object.entries(dentistRepeaterFields)) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 80 || profile[key].some((item) => !item || typeof item !== "object" || Array.isArray(item))) return null;
        const items = profile[key].map((item) => safeObject(item, allowedFields, 16000));
        if (items.some((item) => !item)) return null;
        profile[key] = items;
    }
    if (profile.emergencyAvailable !== undefined && typeof profile.emergencyAvailable !== "boolean") return null;
    return profile;
}

function sanitizeEngineerProfile(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    const profile = safeObject(input, engineerProfileFields, 100000);
    if (!profile) return null;
    for (const key of ["specializations", "technicalSkills", "industryExpertise", "softwareTools", "languages", "certifications"]) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 80 || profile[key].some((value) => typeof value !== "string" || value.length > 240)) return null;
    }
    for (const [key, allowedFields] of Object.entries(engineerRepeaterFields)) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 80 || profile[key].some((item) => !item || typeof item !== "object" || Array.isArray(item))) return null;
        const items = profile[key].map((item) => safeObject(item, allowedFields, 18000));
        if (items.some((item) => !item)) return null;
        if (key === "projects") {
            for (const project of items) {
                if (project.images === undefined) continue;
                if (!Array.isArray(project.images) || project.images.length > 80) return null;
                const images = project.images.map((image) => safeObject(image, new Set(["title", "image"]), 8000));
                if (images.some((image) => !image)) return null;
                project.images = images;
            }
        }
        profile[key] = items;
    }
    return profile;
}

function sanitizeFinancialAdvisorProfile(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    const profile = safeObject(input, financialAdvisorProfileFields, 100000);
    if (!profile) return null;
    for (const key of ["expertise", "clientCategories", "riskProfiles", "languages", "qualifications"]) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 80 || profile[key].some((value) => typeof value !== "string" || value.length > 240)) return null;
    }
    for (const [key, allowedFields] of Object.entries(financialAdvisorRepeaterFields)) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 80 || profile[key].some((item) => !item || typeof item !== "object" || Array.isArray(item))) return null;
        const items = profile[key].map((item) => safeObject(item, allowedFields, 18000));
        if (items.some((item) => !item)) return null;
        if (key === "services") {
            for (const service of items) {
                for (const listField of ["categories", "serviceTypes"]) {
                    if (service[listField] !== undefined && (!Array.isArray(service[listField]) || service[listField].length > 40 || service[listField].some((value) => typeof value !== "string" || value.length > 180))) return null;
                }
            }
        }
        profile[key] = items;
    }
    return profile;
}

function sanitizeInsuranceAgentProfile(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    const profile = safeObject(input, insuranceAgentProfileFields, 120000);
    if (!profile) return null;
    if (profile.workingDays !== undefined && (!Array.isArray(profile.workingDays) || profile.workingDays.length > 7 || profile.workingDays.some((value) => typeof value !== "string" || value.length > 30))) return null;
    for (const [key, allowedFields] of Object.entries(insuranceAgentRepeaterFields)) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 80 || profile[key].some((item) => !item || typeof item !== "object" || Array.isArray(item))) return null;
        const items = profile[key].map((item) => safeObject(item, allowedFields, 16000));
        if (items.some((item) => !item)) return null;
        for (const item of items) {
            const listField = key === "products" ? "benefits" : key === "services" ? "categories" : "";
            if (listField && item[listField] !== undefined && (!Array.isArray(item[listField]) || item[listField].length > 40 || item[listField].some((value) => typeof value !== "string" || value.length > 180))) return null;
            if (key === "services") for (const booleanField of ["onlineAssistance", "homeVisit"]) if (item[booleanField] !== undefined && typeof item[booleanField] !== "boolean") return null;
        }
        profile[key] = items;
    }
    return profile;
}

function sanitizeAstrologerProfile(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    const profile = safeObject(input, astrologerProfileFields, 120000);
    if (!profile) return null;
    for (const key of ["languages", "specializations", "consultationTopics", "astrologyTools", "bookingTypes", "availableDays"]) {
        if (profile[key] !== undefined && (!Array.isArray(profile[key]) || profile[key].length > 80 || profile[key].some((value) => typeof value !== "string" || value.length > 240))) return null;
    }
    for (const [key, allowedFields] of Object.entries(astrologerRepeaterFields)) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 80 || profile[key].some((item) => !item || typeof item !== "object" || Array.isArray(item))) return null;
        const items = profile[key].map((item) => safeObject(item, allowedFields, 16000));
        if (items.some((item) => !item)) return null;
        const listKeys = key === "services" ? ["categories"] : key === "consultationPackages" ? ["features", "consultationModes"] : [];
        for (const item of items) for (const listKey of listKeys) {
            if (item[listKey] !== undefined && (!Array.isArray(item[listKey]) || item[listKey].length > 40 || item[listKey].some((value) => typeof value !== "string" || value.length > 180))) return null;
        }
        profile[key] = items;
    }
    return profile;
}

function sanitizeGraphicDesignerProfile(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    const profile = safeObject(input, graphicDesignerProfileFields, 140000);
    if (!profile) return null;
    for (const key of ["designStyles", "designSkills", "softwareTools", "specializations", "certifications", "workingDays"]) {
        if (profile[key] !== undefined && (!Array.isArray(profile[key]) || profile[key].length > 80 || profile[key].some((value) => typeof value !== "string" || value.length > 240))) return null;
    }
    for (const [key, allowedFields] of Object.entries(graphicDesignerRepeaterFields)) {
        if (profile[key] === undefined) continue;
        if (!Array.isArray(profile[key]) || profile[key].length > 80 || profile[key].some((item) => !item || typeof item !== "object" || Array.isArray(item))) return null;
        const items = profile[key].map((item) => safeObject(item, allowedFields, 18000));
        if (items.some((item) => !item)) return null;
        const listFields = key === "services" ? ["categories"] : key === "packages" ? ["features"] : [];
        for (const item of items) {
            for (const listField of listFields) if (item[listField] !== undefined && (!Array.isArray(item[listField]) || item[listField].length > 50 || item[listField].some((value) => typeof value !== "string" || value.length > 180))) return null;
            if (key === "projects" && item.images !== undefined) {
                if (!Array.isArray(item.images) || item.images.length > 80) return null;
                const images = item.images.map((image) => safeObject(image, new Set(["title", "image"]), 8000));
                if (images.some((image) => !image)) return null;
                item.images = images;
            }
        }
        profile[key] = items;
    }
    return profile;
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
        const isLockedEmployee =
            context.productSlug === "business-profile" &&
            profile.profileKind === "employee" &&
            Boolean(company?.themeLocked) &&
            Boolean(company?.lockedDesign);
        const effectiveProfile = isLockedEmployee
            ? {
                  ...profile.toObject(),
                  theme: company.lockedDesign.theme || profile.theme,
                  data: applyLockedDesignToData(profile.data || {}, company.lockedDesign),
              }
            : profile;
        return res.status(200).json({ success: true, data: {
            product: { slug: context.productSlug, name: product?.name || context.productSlug, description: product?.description || "" },
            user, profile: effectiveProfile, company, member: member ? { status: member.status, designation: member.designation } : null,
            order: { id: order._id, orderNumber: order.orderNumber, orderStatus: order.orderStatus },
            leads,
            subscription: subscription ? { status: subscription.status, cancelAtPeriodEnd: subscription.cancelAtPeriodEnd, currentPeriodEnd: subscription.currentPeriodEnd, nextBillingDate: subscription.nextBillingDate } : null,
            plan: plan ? { name: plan.planName, price: plan.recurringPrice, interval: plan.billingInterval } : null,
            publicUrl, nfcUrl, qrCodeImage,
            themeLockedForUser: Boolean(context.productSlug === "business-profile" && profile.profileKind === "employee" && company?.themeLocked),
            canManageCompany: context.productSlug === "business-profile" && user.accountType === "business_owner",
            canManageSubscription: user.accountType !== "business_employee"
        } });
    } catch (error) { next(error); }
}

export async function createScannedDigitalProfileLead(req, res, next) {
    try {
        const context = await loadOwnedContext(req, res);
        if (!context) return;

        const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
        const phone = typeof req.body?.phone === "string" ? req.body.phone.replace(/[^\d]/g, "") : "";
        const phoneCountryCode = `+${String(req.body?.phoneCountryCode || "+91").replace(/\D/g, "") || "91"}`;
        const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
        const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";

        if (!name || name.length < 2) {
            return res.status(400).json({ success: false, message: "Enter a contact name." });
        }
        if (!phone && !email) {
            return res.status(400).json({ success: false, message: "Enter at least a phone number or email address." });
        }
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return res.status(400).json({ success: false, message: "Enter a valid email address." });
        }

        const lead = await DigitalProfileLead.create({
            profileId: context.profile._id,
            userId: context.user._id,
            name: name.slice(0, 120),
            phone: phone.slice(0, 30),
            phoneCountryCode: phoneCountryCode.slice(0, 5),
            email: email.slice(0, 254),
            message: (message || "Added via Paper Card Scanner (OCR)").slice(0, 2000),
            leadType: 2,
            country: getCountry(req)
        });

        return res.status(201).json({
            success: true,
            message: "Scanned contact saved to Leads.",
            data: {
                lead: {
                    _id: lead._id,
                    name: lead.name,
                    phone: lead.phone,
                    phoneCountryCode: lead.phoneCountryCode,
                    email: lead.email,
                    message: lead.message,
                    leadType: lead.leadType,
                    country: lead.country,
                    createdAt: lead.createdAt
                }
            }
        });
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
                .select("name phone phoneCountryCode email message leadType country createdAt"),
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
        if (profileInput.professionCategory && !professionalCategoryIds.has(profileInput.professionCategory)) return res.status(400).json({ success: false, message: "Choose a valid professional category." });
        if (context.productSlug === "professional-profile") {
            const existingCategory = String(context.profile.data?.professionCategory || "").trim();
            if (existingCategory) {
                if (profileInput.professionCategory && profileInput.professionCategory !== existingCategory) {
                    return res.status(409).json({
                        success: false,
                        message: "Your profession category is locked and cannot be changed once selected.",
                    });
                }
                profileInput.professionCategory = existingCategory;
            }
        }
        if (profileInput.lawyerProfile !== undefined) {
            const lawyerProfile = sanitizeLawyerProfile(profileInput.lawyerProfile);
            if (!lawyerProfile) return res.status(400).json({ success: false, message: "Check the lawyer profile fields and repeater entries before saving." });
            profileInput.lawyerProfile = lawyerProfile;
        }
        if (profileInput.panditProfile !== undefined) {
            const panditProfile = sanitizePanditProfile(profileInput.panditProfile);
            if (!panditProfile) return res.status(400).json({ success: false, message: "Check the pandit profile fields and repeater entries before saving." });
            const bookingPhoneError = normalizePhonePair(panditProfile, "bookingContactPhone", "bookingContactPhoneCountryCode");
            if (bookingPhoneError) return res.status(400).json({ success: false, message: bookingPhoneError });
            profileInput.panditProfile = panditProfile;
        }
        if (profileInput.doctorProfile !== undefined) {
            const doctorProfile = sanitizeDoctorProfile(profileInput.doctorProfile);
            if (!doctorProfile) return res.status(400).json({ success: false, message: "Check the doctor profile fields and repeater entries before saving." });
            const bookingPhoneError = normalizePhonePair(doctorProfile, "whatsAppBookingPhone", "whatsAppBookingPhoneCountryCode");
            if (bookingPhoneError) return res.status(400).json({ success: false, message: bookingPhoneError });
            profileInput.doctorProfile = doctorProfile;
        }
        if (profileInput.photographerProfile !== undefined) {
            const photographerProfile = sanitizePhotographerProfile(profileInput.photographerProfile);
            if (!photographerProfile) return res.status(400).json({ success: false, message: "Check the photographer profile fields and repeater entries before saving." });
            const bookingPhoneError = normalizePhonePair(photographerProfile, "bookingContactPhone", "bookingContactPhoneCountryCode");
            if (bookingPhoneError) return res.status(400).json({ success: false, message: bookingPhoneError });
            profileInput.photographerProfile = photographerProfile;
        }
        if (profileInput.interiorDesignerProfile !== undefined) {
            const interiorDesignerProfile = sanitizeInteriorDesignerProfile(profileInput.interiorDesignerProfile);
            if (!interiorDesignerProfile) return res.status(400).json({ success: false, message: "Check the interior designer profile fields and repeater entries before saving." });
            const bookingPhoneError = normalizePhonePair(interiorDesignerProfile, "whatsAppPhone", "whatsAppPhoneCountryCode");
            if (bookingPhoneError) return res.status(400).json({ success: false, message: bookingPhoneError });
            profileInput.interiorDesignerProfile = interiorDesignerProfile;
        }
        if (profileInput.architectProfile !== undefined) {
            const architectProfile = sanitizeArchitectProfile(profileInput.architectProfile);
            if (!architectProfile) return res.status(400).json({ success: false, message: "Check the architect profile fields and repeater entries before saving." });
            profileInput.architectProfile = architectProfile;
        }
        if (profileInput.makeupArtistProfile !== undefined) {
            const makeupArtistProfile = sanitizeMakeupArtistProfile(profileInput.makeupArtistProfile);
            if (!makeupArtistProfile) return res.status(400).json({ success: false, message: "Check the makeup artist profile fields and repeater entries before saving." });
            const bookingPhoneError = normalizePhonePair(makeupArtistProfile, "bookingContactPhone", "bookingContactPhoneCountryCode");
            if (bookingPhoneError) return res.status(400).json({ success: false, message: bookingPhoneError });
            profileInput.makeupArtistProfile = makeupArtistProfile;
        }
        if (profileInput.physiotherapistProfile !== undefined) {
            const physiotherapistProfile = sanitizePhysiotherapistProfile(profileInput.physiotherapistProfile);
            if (!physiotherapistProfile) return res.status(400).json({ success: false, message: "Check the physiotherapist profile fields and repeater entries before saving." });
            const bookingPhoneError = normalizePhonePair(physiotherapistProfile, "whatsAppPhone", "whatsAppPhoneCountryCode");
            if (bookingPhoneError) return res.status(400).json({ success: false, message: bookingPhoneError });
            profileInput.physiotherapistProfile = physiotherapistProfile;
        }
        if (profileInput.licAgentProfile !== undefined) {
            const licAgentProfile = sanitizeLICAgentProfile(profileInput.licAgentProfile);
            if (!licAgentProfile) return res.status(400).json({ success: false, message: "Check the LIC agent profile fields and repeater entries before saving." });
            const bookingPhoneError = normalizePhonePair(licAgentProfile, "whatsAppPhone", "whatsAppPhoneCountryCode");
            if (bookingPhoneError) return res.status(400).json({ success: false, message: bookingPhoneError });
            profileInput.licAgentProfile = licAgentProfile;
        }
        if (profileInput.dentistProfile !== undefined) {
            const dentistProfile = sanitizeDentistProfile(profileInput.dentistProfile);
            if (!dentistProfile) return res.status(400).json({ success: false, message: "Check the dentist profile fields and repeater entries before saving." });
            const bookingPhoneError = normalizePhonePair(dentistProfile, "whatsAppPhone", "whatsAppPhoneCountryCode");
            if (bookingPhoneError) return res.status(400).json({ success: false, message: bookingPhoneError });
            profileInput.dentistProfile = dentistProfile;
        }
        if (profileInput.engineerProfile !== undefined) {
            const engineerProfile = sanitizeEngineerProfile(profileInput.engineerProfile);
            if (!engineerProfile) return res.status(400).json({ success: false, message: "Check the engineer profile fields and repeater entries before saving." });
            profileInput.engineerProfile = engineerProfile;
        }
        if (profileInput.financialAdvisorProfile !== undefined) {
            const financialAdvisorProfile = sanitizeFinancialAdvisorProfile(profileInput.financialAdvisorProfile);
            if (!financialAdvisorProfile) return res.status(400).json({ success: false, message: "Check the financial advisor profile fields and repeater entries before saving." });
            profileInput.financialAdvisorProfile = financialAdvisorProfile;
        }
        if (profileInput.insuranceAgentProfile !== undefined) {
            const insuranceAgentProfile = sanitizeInsuranceAgentProfile(profileInput.insuranceAgentProfile);
            if (!insuranceAgentProfile) return res.status(400).json({ success: false, message: "Check the insurance agent profile fields and repeater entries before saving." });
            const whatsAppPhoneError = normalizePhonePair(insuranceAgentProfile, "whatsAppPhone", "whatsAppPhoneCountryCode");
            if (whatsAppPhoneError) return res.status(400).json({ success: false, message: whatsAppPhoneError });
            const contactPhoneError = normalizePhonePair(insuranceAgentProfile, "contactNumber", "contactNumberCountryCode");
            if (contactPhoneError) return res.status(400).json({ success: false, message: contactPhoneError });
            profileInput.insuranceAgentProfile = insuranceAgentProfile;
        }
        if (profileInput.astrologerProfile !== undefined) {
            const astrologerProfile = sanitizeAstrologerProfile(profileInput.astrologerProfile);
            if (!astrologerProfile) return res.status(400).json({ success: false, message: "Check the astrologer profile fields and repeater entries before saving." });
            const whatsAppPhoneError = normalizePhonePair(astrologerProfile, "whatsAppPhone", "whatsAppPhoneCountryCode");
            if (whatsAppPhoneError) return res.status(400).json({ success: false, message: whatsAppPhoneError });
            profileInput.astrologerProfile = astrologerProfile;
        }
        if (profileInput.graphicDesignerProfile !== undefined) {
            const graphicDesignerProfile = sanitizeGraphicDesignerProfile(profileInput.graphicDesignerProfile);
            if (!graphicDesignerProfile) return res.status(400).json({ success: false, message: "Check the graphic designer profile fields and repeater entries before saving." });
            const whatsAppPhoneError = normalizePhonePair(graphicDesignerProfile, "whatsAppPhone", "whatsAppPhoneCountryCode");
            if (whatsAppPhoneError) return res.status(400).json({ success: false, message: whatsAppPhoneError });
            profileInput.graphicDesignerProfile = graphicDesignerProfile;
        }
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
        if (profileInput.builderConfig !== undefined) {
            if (!profileInput.builderConfig || typeof profileInput.builderConfig !== "object" || Array.isArray(profileInput.builderConfig)) {
                return res.status(400).json({ success: false, message: "Invalid profile builder configuration." });
            }
            if (JSON.stringify(profileInput.builderConfig).length > 150000) {
                return res.status(400).json({ success: false, message: "Profile builder configuration is too large." });
            }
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
        const isLockedEmployee =
            context.productSlug === "business-profile" &&
            context.profile.profileKind === "employee" &&
            Boolean(context.company?.themeLocked) &&
            Boolean(context.company?.lockedDesign);
        const storedProfileData = { ...profileInput };
        if (context.productSlug === "business-profile") for (const key of businessUserFields) delete storedProfileData[key];
        if (isLockedEmployee) {
            const lockedData = applyLockedDesignToData(storedProfileData, context.company.lockedDesign);
            Object.assign(storedProfileData, lockedData);
            context.profile.theme = context.company.lockedDesign.theme || context.profile.theme;
        }
        context.profile.data = storedProfileData;
        if (String(profileInput.displayName || profileInput.companyName || context.user.name || "").trim()) context.profile.status = "active";
        await context.profile.save();

        let company = context.company;
        const companyInput = safeObject(req.body?.company, companyFields);
        if (company && context.user.accountType === "business_owner" && context.productSlug === "business-profile") {
            let companyDirty = false;
            if (companyInput && Object.keys(companyInput).length) {
                if (companyInput.companyName !== undefined && !String(companyInput.companyName).trim()) return res.status(400).json({ success: false, message: "Company name cannot be empty." });
                const submittedCompanySlug = typeof companyInput.slug === "string" ? companyInput.slug.trim().toLowerCase() : "";
                let requestedCompanySlug = submittedCompanySlug || company.slug;
                if (companyInput.companyName && submittedCompanySlug === company.slug && String(companyInput.companyName).trim() !== company.companyName) requestedCompanySlug = await uniqueCompanySlug(companyInput.companyName, company._id);
                if (!/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/.test(requestedCompanySlug) || requestedCompanySlug.length > 40) return res.status(400).json({ success: false, message: "Business URL must be 3–40 characters using lowercase letters, numbers, and hyphens." });
                if (["signin", "signup", "dashboard", "safety", "review", "profile", "digital", "payment", "admin", "products", "vehicle-profile", "car-sampark-tag"].includes(requestedCompanySlug)) return res.status(400).json({ success: false, message: "That business URL is reserved. Choose another slug." });
                if (await CompanyProfile.exists({ _id: { $ne: company._id }, $or: [{ slug: requestedCompanySlug }, { previousSlugs: requestedCompanySlug }] })) return res.status(409).json({ success: false, message: `That business URL is in use. Try ${await uniqueCompanySlug(companyInput.companyName || requestedCompanySlug, company._id)}.` });
                companyInput.slug = requestedCompanySlug;
                for (const key of ["coverImages", "services", "products", "gallery", "videos", "articles", "testimonials", "openingHours", "socialLinks", "customLinks", "ctas", "embeds", "faqs", "documents", "serviceAreas"]) if (companyInput[key] !== undefined && !Array.isArray(companyInput[key])) return res.status(400).json({ success: false, message: `${key} must be a list.` });
                for (const key of ["contact", "location"]) if (companyInput[key] !== undefined && (!companyInput[key] || typeof companyInput[key] !== "object" || Array.isArray(companyInput[key]))) return res.status(400).json({ success: false, message: `${key} must be a JSON object.` });
                const companyPhoneError = normalizePhonePair(companyInput.contact, "phone", "phoneCountryCode");
                if (companyPhoneError) return res.status(400).json({ success: false, message: companyPhoneError });
                if (company.slug !== requestedCompanySlug && !company.previousSlugs.includes(company.slug)) company.previousSlugs.push(company.slug);
                company.previousSlugs = company.previousSlugs.slice(-20);
                Object.assign(company, companyInput);
                companyDirty = true;
            }
            // Keep lockedDesign snapshot synced with the owner's latest design
            company.lockedDesign = extractLockedDesign(storedProfileData, context.profile.theme);
            company.markModified("lockedDesign");
            companyDirty = true;
            if (companyDirty) await company.save();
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

        // Support both ?days=7|14|30|90|365 and legacy ?period=week|month|year
        const legacyPeriod = String(req.query.period || "");
        let days = Number(req.query.days || 0);
        if (![7, 14, 30, 90, 365].includes(days)) {
            days = legacyPeriod === "week" ? 7 : legacyPeriod === "year" ? 365 : 30;
        }
        const period = days <= 7 ? "week" : days >= 365 ? "year" : "month";
        const requestedGranularity = String(req.query.granularity || "").toLowerCase();
        const granularity = ["hour", "day", "month"].includes(requestedGranularity)
            ? requestedGranularity
            : days >= 180
              ? "month"
              : "day";

        const end = new Date();
        const start = new Date(end);
        if (granularity === "hour") {
            start.setMinutes(0, 0, 0);
            start.setTime(start.getTime() - 23 * 60 * 60 * 1000);
        } else if (granularity === "month") {
            start.setUTCHours(0, 0, 0, 0);
            start.setUTCDate(1);
            start.setUTCMonth(start.getUTCMonth() - 11);
        } else {
            start.setUTCHours(0, 0, 0, 0);
            start.setUTCDate(start.getUTCDate() - (days - 1));
        }

        const spanMs = Math.max(1, end.getTime() - start.getTime());
        const prevStart = new Date(start.getTime() - spanMs);
        const prevEnd = new Date(start.getTime() - 1);

        const match = { profileId: context.profile._id, viewedAt: { $gte: start, $lte: end } };
        const prevMatch = { profileId: context.profile._id, viewedAt: { $gte: prevStart, $lte: prevEnd } };
        const eventMatch = { profileId: context.profile._id, occurredAt: { $gte: start, $lte: end } };
        const prevEventMatch = { profileId: context.profile._id, occurredAt: { $gte: prevStart, $lte: prevEnd } };

        const dateFmt =
            granularity === "hour"
                ? "%Y-%m-%dT%H"
                : granularity === "month"
                  ? "%Y-%m"
                  : "%Y-%m-%d";

        const [
            viewsAgg,
            prevViewsCount,
            prevUniqueList,
            eventsAgg,
            prevEventsAgg,
            channelsAgg,
            devicesAgg,
            countriesAgg,
            citiesAgg,
            topLinksAgg,
            peakHoursAgg,
            campaignsAgg,
        ] = await Promise.all([
            DigitalProfileScan.aggregate([
                { $match: match },
                {
                    $group: {
                        _id: {
                            key: { $dateToString: { format: dateFmt, date: "$viewedAt", timezone: "UTC" } },
                            source: "$source",
                        },
                        count: { $sum: 1 },
                        visitors: { $addToSet: "$sessionId" },
                    },
                },
            ]),
            DigitalProfileScan.countDocuments(prevMatch),
            DigitalProfileScan.distinct("sessionId", { ...prevMatch, sessionId: { $ne: "" } }),
            DigitalProfileEvent.aggregate([
                { $match: eventMatch },
                { $group: { _id: "$eventType", count: { $sum: 1 } } },
            ]),
            DigitalProfileEvent.aggregate([
                { $match: prevEventMatch },
                { $group: { _id: "$eventType", count: { $sum: 1 } } },
            ]),
            DigitalProfileScan.aggregate([
                { $match: match },
                { $group: { _id: "$source", count: { $sum: 1 } } },
            ]),
            DigitalProfileScan.aggregate([
                { $match: match },
                { $group: { _id: "$deviceType", count: { $sum: 1 } } },
            ]),
            DigitalProfileScan.aggregate([
                { $match: match },
                { $group: { _id: "$country", count: { $sum: 1 } } },
                { $sort: { count: -1 } },
                { $limit: 10 },
            ]),
            DigitalProfileScan.aggregate([
                { $match: match },
                { $group: { _id: "$city", count: { $sum: 1 } } },
                { $sort: { count: -1 } },
                { $limit: 10 },
            ]),
            DigitalProfileEvent.aggregate([
                {
                    $match: {
                        ...eventMatch,
                        eventType: { $in: ["link_click", "cta_click", "save", "vcard_download"] },
                    },
                },
                {
                    $group: {
                        _id: { eventType: "$eventType", eventKey: "$eventKey" },
                        count: { $sum: 1 },
                    },
                },
                { $sort: { count: -1 } },
                { $limit: 12 },
            ]),
            DigitalProfileScan.aggregate([
                { $match: match },
                {
                    $group: {
                        _id: {
                            dow: { $dayOfWeek: "$viewedAt" }, // 1=Sun..7=Sat
                            hour: { $hour: "$viewedAt" }, // 0..23
                        },
                        count: { $sum: 1 },
                    },
                },
            ]),
            DigitalProfileScan.aggregate([
                { $match: match },
                {
                    $group: {
                        _id: {
                            source: { $cond: [{ $ne: ["$utmSource", ""] }, "$utmSource", { $cond: [{ $ne: ["$referrer", ""] }, "$referrer", "Direct"] }] },
                            medium: { $ifNull: ["$utmMedium", ""] },
                            campaign: { $ifNull: ["$utmCampaign", ""] },
                        },
                        views: { $sum: 1 },
                        visitors: { $addToSet: "$sessionId" },
                    },
                },
                { $sort: { views: -1 } },
                { $limit: 12 },
            ]),
        ]);

        const bucketCount = granularity === "hour" ? 24 : granularity === "month" ? 12 : days;
        const chart = Array.from({ length: bucketCount }, (_, i) => {
            const d = new Date(start);
            let key = "";
            let label = "";
            if (granularity === "hour") {
                d.setTime(start.getTime() + i * 60 * 60 * 1000);
                key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}T${String(d.getUTCHours()).padStart(2, "0")}`;
                label = `${String(d.getUTCHours()).padStart(2, "0")}:00`;
            } else if (granularity === "month") {
                d.setUTCMonth(start.getUTCMonth() + i);
                key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
                label = new Intl.DateTimeFormat("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" }).format(d);
            } else {
                d.setUTCDate(start.getUTCDate() + i);
                key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
                label = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(d);
            }
            const entries = viewsAgg.filter((row) => row._id.key === key);
            const uniqueSet = new Set(entries.flatMap((row) => (row.visitors || []).filter(Boolean)));
            return {
                key,
                label,
                views: entries.reduce((sum, row) => sum + row.count, 0),
                unique: uniqueSet.size,
                qr: entries.filter((row) => row._id.source === "qr").reduce((sum, row) => sum + row.count, 0),
                nfc: entries.filter((row) => row._id.source === "nfc").reduce((sum, row) => sum + row.count, 0),
                link: entries.filter((row) => row._id.source === "link").reduce((sum, row) => sum + row.count, 0),
            };
        });

        const eventCounts = Object.fromEntries(eventsAgg.map((e) => [e._id, e.count]));
        const prevEventCounts = Object.fromEntries(prevEventsAgg.map((e) => [e._id, e.count]));

        const totalViews = viewsAgg.reduce((sum, row) => sum + row.count, 0);
        const uniqueVisitors = new Set(viewsAgg.flatMap((row) => (row.visitors || []).filter(Boolean))).size;
        const totalSaves = (eventCounts.save || 0) + (eventCounts.vcard_download || 0);
        const totalLeads = eventCounts.lead || 0;

        const prevSaves = (prevEventCounts.save || 0) + (prevEventCounts.vcard_download || 0);
        const prevLeads = prevEventCounts.lead || 0;
        const prevUnique = prevUniqueList.length;

        const pctDelta = (curr, prev) => {
            if (!prev && !curr) return 0;
            if (!prev) return null; // "New"
            return Math.round(((curr - prev) / prev) * 100);
        };

        const channels = { nfc: 0, qr: 0, link: 0 };
        for (const row of channelsAgg) {
            if (row._id === "nfc") channels.nfc = row.count;
            else if (row._id === "qr") channels.qr = row.count;
            else channels.link += row.count;
        }

        const devices = { mobile: 0, tablet: 0, desktop: 0, unknown: 0 };
        for (const row of devicesAgg) {
            if (row._id === "mobile") devices.mobile = row.count;
            else if (row._id === "tablet") devices.tablet = row.count;
            else if (row._id === "desktop") devices.desktop = row.count;
            else devices.unknown += row.count;
        }

        return res.status(200).json({
            success: true,
            data: {
                period,
                days,
                granularity,
                totals: {
                    views: totalViews,
                    uniqueVisitors,
                    saves: eventCounts.save || 0,
                    vcardDownloads: eventCounts.vcard_download || 0,
                    totalSaves,
                    linkClicks: eventCounts.link_click || 0,
                    ctaClicks: eventCounts.cta_click || 0,
                    leads: totalLeads,
                    conversionRate: totalViews > 0 ? Math.round((totalLeads / totalViews) * 1000) / 10 : 0,
                },
                previous: {
                    views: prevViewsCount,
                    uniqueVisitors: prevUnique,
                    totalSaves: prevSaves,
                    leads: prevLeads,
                },
                deltas: {
                    viewsPct: pctDelta(totalViews, prevViewsCount),
                    uniquePct: pctDelta(uniqueVisitors, prevUnique),
                    savesPct: pctDelta(totalSaves, prevSaves),
                    leadsPct: pctDelta(totalLeads, prevLeads),
                },
                channels,
                devices,
                countries: countriesAgg.map((item) => ({ name: item._id || "Unknown", count: item.count })),
                cities: citiesAgg.map((item) => ({ name: item._id || "Unknown", count: item.count })),
                topLinks: topLinksAgg.map((item) => ({
                    key: `${item._id.eventType}:${item._id.eventKey || "action"}`,
                    eventType: item._id.eventType,
                    label: item._id.eventKey || String(item._id.eventType || "Action").replaceAll("_", " "),
                    count: item.count,
                })),
                peakHours: peakHoursAgg.map((item) => ({
                    dow: Number(item._id.dow || 1) - 1, // convert to 0=Sun..6=Sat
                    hour: Number(item._id.hour || 0),
                    count: item.count,
                })),
                campaigns: campaignsAgg.map((item) => ({
                    source: item._id.source || "Direct",
                    medium: item._id.medium || "—",
                    campaign: item._id.campaign || "—",
                    views: item.views,
                    uniqueVisitors: (item.visitors || []).filter(Boolean).length,
                })),
                chart,
            },
        });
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
        const { name, email, password, designation = "", role = "member", department = "" } = req.body || {};
        if (typeof name !== "string" || !name.trim() || typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return res.status(400).json({ success: false, message: "Enter the employee’s name and a valid email address." });
        if (typeof password !== "string" || password.length < 10) return res.status(400).json({ success: false, message: "Set an initial password with at least 10 characters. The employee can change it after signing in." });
        const normalizedEmail = email.trim().toLowerCase();
        if (await User.existsByEmail(normalizedEmail)) return res.status(409).json({ success: false, message: "An account with this email already exists." });
        const safeRole = ["admin", "manager", "member"].includes(role) ? role : "member";
        const safeDept = String(department || "").trim().slice(0, 80);
        const company = await ensureCompany(await User.findById(req.user.id).select("name accountType"), ownerOrder);
        const employee = await User.create({ name: name.trim(), email: normalizedEmail, password: await bcrypt.hash(password, 12), accountType: "business_employee", parentBusinessOwnerId: req.user.id, isActive: false });
        const member = await BusinessTeamMember.create({ ownerUserId: req.user.id, employeeUserId: employee._id, companyId: company._id, designation: String(designation).trim().slice(0, 120), role: safeRole, department: safeDept, createdBy: req.user.id, status: "pending_payment" });
        return res.status(201).json({ success: true, message: "Employee login created. Start their ₹99/month profile subscription to activate dashboard access.", data: { id: member._id, employee: { id: employee._id, name: employee.name, email: employee.email }, role: member.role, department: member.department, status: member.status } });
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

export async function updateBusinessTeamMember(req, res, next) {
    try {
        const member = await BusinessTeamMember.findOne({ _id: req.params.memberId, ownerUserId: req.user.id });
        if (!member) return res.status(404).json({ success: false, message: "Team member was not found." });

        const employee = await User.findById(member.employeeUserId).select("+password");
        if (!employee) return res.status(404).json({ success: false, message: "Employee account not found." });

        const { name, email, designation, role, department, permissions, password } = req.body || {};

        if (name !== undefined) {
            if (typeof name !== "string" || !name.trim()) {
                return res.status(400).json({ success: false, message: "Enter a valid employee name." });
            }
            employee.name = name.trim().slice(0, 120);
        }

        if (email !== undefined) {
            const normalizedEmail = String(email || "").trim().toLowerCase();
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
                return res.status(400).json({ success: false, message: "Enter a valid email address." });
            }
            if (normalizedEmail !== String(employee.email || "").toLowerCase()) {
                if (await User.existsByEmail(normalizedEmail)) {
                    return res.status(409).json({ success: false, message: "An account with this email already exists." });
                }
                employee.email = normalizedEmail;
            }
        }

        if (password !== undefined && String(password).length > 0) {
            if (typeof password !== "string" || password.length < 10) {
                return res.status(400).json({ success: false, message: "New password must be at least 10 characters." });
            }
            employee.password = await bcrypt.hash(password, 12);
        }

        let memberChanged = false;
        if (designation !== undefined) {
            member.designation = String(designation || "").trim().slice(0, 120);
            memberChanged = true;
        }
        if (role !== undefined && ["admin", "manager", "member"].includes(role)) {
            member.role = role;
            memberChanged = true;
        }
        if (department !== undefined) {
            member.department = String(department || "").trim().slice(0, 80);
            memberChanged = true;
        }
        if (permissions && typeof permissions === "object") {
            const permKeys = ["canEditDesign", "canEditBio", "canEditContact", "canEditLinks"];
            const nextPerm = {
                canEditDesign: member.permissions?.canEditDesign ?? null,
                canEditBio: member.permissions?.canEditBio ?? null,
                canEditContact: member.permissions?.canEditContact ?? null,
                canEditLinks: member.permissions?.canEditLinks ?? null,
            };
            for (const key of permKeys) {
                if (key in permissions) {
                    const val = permissions[key];
                    nextPerm[key] = typeof val === "boolean" ? val : null;
                }
            }
            member.permissions = nextPerm;
            member.markModified("permissions");
            memberChanged = true;
        }
        if (memberChanged) {
            await member.save();
        }

        await employee.save();

        return res.status(200).json({
            success: true,
            message: "Team member updated.",
            data: {
                id: member._id,
                designation: member.designation,
                role: member.role || "member",
                department: member.department || "",
                permissions: member.permissions || {},
                employee: { id: employee._id, name: employee.name, email: employee.email },
            },
        });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ success: false, message: "An account with this email already exists." });
        next(error);
    }
}

export async function deleteBusinessTeamMember(req, res, next) {
    try {
        const member = await BusinessTeamMember.findOne({ _id: req.params.memberId, ownerUserId: req.user.id });
        if (!member) return res.status(404).json({ success: false, message: "Team member was not found." });

        const employeeId = member.employeeUserId;
        const [hasOrder, hasSub] = await Promise.all([
            Order.exists({ userId: employeeId }),
            Subscription.exists({ beneficiaryUserId: employeeId }),
        ]);

        await BusinessTeamMember.deleteOne({ _id: member._id });

        if (!hasOrder && !hasSub) {
            await User.deleteOne({ _id: employeeId, parentBusinessOwnerId: req.user.id });
        } else {
            await User.findByIdAndUpdate(employeeId, { $set: { isActive: false } });
        }

        return res.status(200).json({
            success: true,
            message: hasOrder || hasSub
                ? "Team member removed and login deactivated."
                : "Team member deleted.",
        });
    } catch (error) {
        next(error);
    }
}

export async function bulkImportBusinessTeam(req, res, next) {
    try {
        const owner = await User.findById(req.user.id).select("name accountType");
        if (owner?.accountType !== "business_owner") {
            return res.status(403).json({ success: false, message: "Only the business owner can import team members." });
        }
        const ownerOrder = await getOwnedProductOrder(req.user.id, "business-profile");
        if (!ownerOrder) {
            return res.status(403).json({ success: false, message: "An active Business Profile subscription is required." });
        }
        const rows = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 100) : [];
        if (!rows.length) {
            return res.status(400).json({ success: false, message: "Upload a CSV with at least one employee row." });
        }

        const company = await ensureCompany(owner, ownerOrder);
        const created = [];
        const skipped = [];
        const errors = [];
        const seenEmails = new Set();

        for (let i = 0; i < rows.length; i += 1) {
            const raw = rows[i] || {};
            const rowNum = i + 1;
            const name = String(raw.name || "").trim().slice(0, 120);
            const email = String(raw.email || "").trim().toLowerCase();
            const designation = String(raw.designation || "").trim().slice(0, 120);
            let password = String(raw.password || "").trim();

            if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                errors.push({ row: rowNum, email: email || "—", reason: "Invalid name or email." });
                continue;
            }
            if (seenEmails.has(email)) {
                skipped.push({ row: rowNum, email, reason: "Duplicate row in CSV." });
                continue;
            }
            seenEmails.add(email);

            if (await User.existsByEmail(email)) {
                skipped.push({ row: rowNum, email, reason: "Email already exists." });
                continue;
            }

            let generatedPassword = "";
            if (!password) {
                generatedPassword = `Bq${randomBytes(5).toString("hex")}!9`;
                password = generatedPassword;
            } else if (password.length < 10) {
                errors.push({ row: rowNum, email, reason: "Password must be at least 10 characters." });
                continue;
            }

            try {
                const employee = await User.create({
                    name,
                    email,
                    password: await bcrypt.hash(password, 12),
                    accountType: "business_employee",
                    parentBusinessOwnerId: req.user.id,
                    isActive: false,
                });
                const member = await BusinessTeamMember.create({
                    ownerUserId: req.user.id,
                    employeeUserId: employee._id,
                    companyId: company._id,
                    designation,
                    createdBy: req.user.id,
                    status: "pending_payment",
                });
                created.push({
                    id: String(member._id),
                    name,
                    email,
                    designation,
                    generatedPassword: generatedPassword || null,
                });
            } catch (err) {
                if (err?.code === 11000) skipped.push({ row: rowNum, email, reason: "Email already registered." });
                else errors.push({ row: rowNum, email, reason: "Could not create account." });
            }
        }

        return res.status(200).json({
            success: true,
            message: `Imported ${created.length} team member${created.length === 1 ? "" : "s"}${skipped.length ? `, skipped ${skipped.length}` : ""}${errors.length ? `, ${errors.length} errors` : ""}.`,
            data: { created, skipped, errors },
        });
    } catch (error) {
        next(error);
    }
}

export async function updateBusinessTeamSettings(req, res, next) {
    try {
        const owner = await User.findById(req.user.id).select("name accountType");
        if (owner?.accountType !== "business_owner") {
            return res.status(403).json({ success: false, message: "Only the business owner can update team settings." });
        }
        const ownerOrder = await getOwnedProductOrder(req.user.id, "business-profile");
        if (!ownerOrder) {
            return res.status(403).json({ success: false, message: "An active Business Profile subscription is required." });
        }
        const { company, profile } = await getOrCreateProfile(owner, ownerOrder, "business-profile");

        if (typeof req.body?.themeLocked === "boolean") {
            company.themeLocked = req.body.themeLocked;
            if (req.body.themeLocked && profile) {
                company.lockedDesign = extractLockedDesign(profile.data || {}, profile.theme);
                company.markModified("lockedDesign");
            }
        }
        if (typeof req.body?.leaverRedirectEnabled === "boolean") {
            company.leaverRedirectEnabled = req.body.leaverRedirectEnabled;
        }
        if (req.body?.defaultMemberPermissions && typeof req.body.defaultMemberPermissions === "object") {
            const incoming = req.body.defaultMemberPermissions;
            const prev = company.defaultMemberPermissions || {};
            company.defaultMemberPermissions = {
                canEditDesign: typeof incoming.canEditDesign === "boolean" ? incoming.canEditDesign : prev.canEditDesign !== false,
                canEditBio: typeof incoming.canEditBio === "boolean" ? incoming.canEditBio : prev.canEditBio !== false,
                canEditContact: typeof incoming.canEditContact === "boolean" ? incoming.canEditContact : prev.canEditContact !== false,
                canEditLinks: typeof incoming.canEditLinks === "boolean" ? incoming.canEditLinks : prev.canEditLinks !== false,
            };
            if (company.defaultMemberPermissions.canEditDesign === false && !company.themeLocked) {
                company.themeLocked = true;
                if (profile) {
                    company.lockedDesign = extractLockedDesign(profile.data || {}, profile.theme);
                    company.markModified("lockedDesign");
                }
            }
            company.markModified("defaultMemberPermissions");
        }
        await company.save();

        return res.status(200).json({
            success: true,
            message: "Team settings saved.",
            data: {
                themeLocked: Boolean(company.themeLocked),
                leaverRedirectEnabled: company.leaverRedirectEnabled !== false,
                lockedDesign: company.lockedDesign || null,
                defaultMemberPermissions: {
                    canEditDesign: company.defaultMemberPermissions?.canEditDesign !== false && !company.themeLocked,
                    canEditBio: company.defaultMemberPermissions?.canEditBio !== false,
                    canEditContact: company.defaultMemberPermissions?.canEditContact !== false,
                    canEditLinks: company.defaultMemberPermissions?.canEditLinks !== false,
                },
            },
        });
    } catch (error) {
        next(error);
    }
}

export async function getBusinessTeamAnalytics(req, res, next) {
    try {
        const owner = await User.findById(req.user.id).select("name accountType");
        if (owner?.accountType !== "business_owner") {
            return res.status(403).json({ success: false, message: "Only the business owner can view team analytics." });
        }
        const ownerOrder = await getOwnedProductOrder(req.user.id, "business-profile");
        if (!ownerOrder) {
            return res.status(403).json({ success: false, message: "An active Business Profile subscription is required." });
        }
        const { company, profile: ownerProfile } = await getOrCreateProfile(owner, ownerOrder, "business-profile");
        const days = Math.min(Math.max(Number(req.query.days || 30), 7), 90);
        const startDate = new Date();
        startDate.setHours(0, 0, 0, 0);
        startDate.setDate(startDate.getDate() - (days - 1));

        const members = await BusinessTeamMember.find({ ownerUserId: req.user.id, companyId: company._id })
            .populate("employeeUserId", "name email isActive")
            .populate("profileId", "slug status")
            .lean();

        const departmentFilter = String(req.query.department || "").trim().toLowerCase();

        const profileMetaAll = [];
        if (ownerProfile?._id) {
            profileMetaAll.push({
                profileId: String(ownerProfile._id),
                userId: String(req.user.id),
                name: owner.name || "Owner",
                email: "",
                designation: "Business Owner",
                role: "owner",
                department: "Leadership",
                slug: ownerProfile.slug || "",
                status: "active",
            });
        }
        for (const m of members) {
            if (m.profileId?._id) {
                profileMetaAll.push({
                    profileId: String(m.profileId._id),
                    userId: String(m.employeeUserId?._id || ""),
                    name: m.employeeUserId?.name || "Team member",
                    email: m.employeeUserId?.email || "",
                    designation: m.designation || "Team member",
                    role: m.role || "member",
                    department: String(m.department || "").trim() || "General",
                    slug: m.profileId.slug || "",
                    status: m.status || "active",
                });
            }
        }

        const departments = Array.from(new Set(profileMetaAll.map((p) => p.department).filter(Boolean))).sort();
        const profileMeta = departmentFilter
            ? profileMetaAll.filter((p) => p.department.toLowerCase() === departmentFilter)
            : profileMetaAll;

        const profileObjIds = profileMeta.map((p) => new mongoose.Types.ObjectId(p.profileId));
        const allProfileObjIds = profileMetaAll.map((p) => new mongoose.Types.ObjectId(p.profileId));
        const matchBase = { profileId: { $in: profileObjIds }, createdAt: { $gte: startDate } };
        const matchAllBase = { profileId: { $in: allProfileObjIds }, createdAt: { $gte: startDate } };

        const [scansByProfile, eventsByProfile, dailyScans, dailyEvents, uniqueVisitorsList, leadsByStatus, allScansByProfile] =
            profileObjIds.length
                ? await Promise.all([
                      DigitalProfileScan.aggregate([
                          { $match: matchBase },
                          { $group: { _id: "$profileId", views: { $sum: 1 } } },
                      ]),
                      DigitalProfileEvent.aggregate([
                          { $match: matchBase },
                          { $group: { _id: { profileId: "$profileId", eventType: "$eventType" }, count: { $sum: 1 } } },
                      ]),
                      DigitalProfileScan.aggregate([
                          { $match: matchBase },
                          {
                              $group: {
                                  _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
                                  views: { $sum: 1 },
                              },
                          },
                          { $sort: { _id: 1 } },
                      ]),
                      DigitalProfileEvent.aggregate([
                          { $match: matchBase },
                          {
                              $group: {
                                  _id: {
                                      date: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
                                      eventType: "$eventType",
                                  },
                                  count: { $sum: 1 },
                              },
                          },
                      ]),
                      DigitalProfileScan.distinct("sessionId", { ...matchBase, sessionId: { $ne: "" } }),
                      DigitalProfileLead.aggregate([
                          { $match: matchBase },
                          { $group: { _id: "$status", count: { $sum: 1 } } },
                      ]),
                      DigitalProfileScan.aggregate([
                          { $match: matchAllBase },
                          { $group: { _id: "$profileId", views: { $sum: 1 } } },
                      ]),
                  ])
                : [[], [], [], [], [], [], []];

        const viewsMap = new Map(scansByProfile.map((r) => [String(r._id), Number(r.views || 0)]));
        const allViewsMap = new Map(allScansByProfile.map((r) => [String(r._id), Number(r.views || 0)]));
        const pipeline = { new: 0, contacted: 0, won: 0, lost: 0 };
        for (const r of leadsByStatus) {
            const k = ["new", "contacted", "won", "lost"].includes(r._id) ? r._id : "new";
            pipeline[k] += Number(r.count || 0);
        }
        const eventMap = new Map();
        for (const r of eventsByProfile) {
            const pid = String(r._id.profileId);
            if (!eventMap.has(pid)) eventMap.set(pid, {});
            eventMap.get(pid)[r._id.eventType] = Number(r.count || 0);
        }

        let totalViews = 0;
        let totalClicks = 0;
        let totalSaves = 0;
        let totalLeads = 0;

        const leaderboard = profileMeta
            .map((p) => {
                const views = viewsMap.get(p.profileId) || 0;
                const ev = eventMap.get(p.profileId) || {};
                const clicks = (ev.link_click || 0) + (ev.cta_click || 0);
                const saves = (ev.vcard_download || 0) + (ev.save || 0);
                const leads = ev.lead || 0;
                totalViews += views;
                totalClicks += clicks;
                totalSaves += saves;
                totalLeads += leads;
                return { ...p, views, clicks, saves, leads };
            })
            .sort((a, b) => b.views - a.views || b.leads - a.leads);

        const dayScanMap = new Map(dailyScans.map((d) => [d._id, Number(d.views || 0)]));
        const dayEventMap = new Map();
        for (const r of dailyEvents) {
            const dKey = r._id.date;
            if (!dayEventMap.has(dKey)) dayEventMap.set(dKey, { clicks: 0, leads: 0 });
            const bucket = dayEventMap.get(dKey);
            if (r._id.eventType === "lead") bucket.leads += Number(r.count || 0);
            else if (r._id.eventType === "link_click" || r._id.eventType === "cta_click") {
                bucket.clicks += Number(r.count || 0);
            }
        }

        const chart = [];
        for (let i = 0; i < days; i += 1) {
            const d = new Date(startDate);
            d.setDate(startDate.getDate() + i);
            const key = d.toISOString().slice(0, 10);
            const ev = dayEventMap.get(key) || { clicks: 0, leads: 0 };
            chart.push({
                date: key,
                label: d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }),
                views: dayScanMap.get(key) || 0,
                clicks: ev.clicks,
                leads: ev.leads,
            });
        }

        const activeSeats = members.filter((m) => m.status === "active").length;
        const pendingSeats = members.filter((m) => m.status === "pending_payment").length;
        const suspendedSeats = members.filter((m) => m.status === "suspended").length;

        const deptBucketMap = new Map();
        for (const p of profileMetaAll) {
            const dName = p.department || "General";
            if (!deptBucketMap.has(dName)) {
                deptBucketMap.set(dName, { department: dName, members: 0, views: 0 });
            }
            const b = deptBucketMap.get(dName);
            b.members += 1;
            b.views += allViewsMap.get(p.profileId) || 0;
        }
        const departmentBreakdown = Array.from(deptBucketMap.values()).sort((a, b) => b.views - a.views);

        return res.status(200).json({
            success: true,
            data: {
                days,
                department: departmentFilter || "",
                departments,
                departmentBreakdown,
                pipeline,
                totals: {
                    views: totalViews,
                    uniqueVisitors: uniqueVisitorsList.length,
                    clicks: totalClicks,
                    saves: totalSaves,
                    leads: totalLeads,
                    wonLeads: pipeline.won,
                    conversionRate: totalViews > 0 ? Math.round((totalLeads / totalViews) * 1000) / 10 : 0,
                    activeSeats,
                    pendingSeats,
                    suspendedSeats,
                },
                leaderboard,
                chart,
            },
        });
    } catch (error) {
        next(error);
    }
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
    if (!profile) return { profile: null, ended: false, redirectedToCompany: false };
    const company = profile.companyId ? await CompanyProfile.findById(profile.companyId) : null;
    if (profile.status !== "active") return { profile: null, ended: false, redirectedToCompany: false };
    const [order, user] = await Promise.all([Order.findById(profile.orderId).select("_id"), User.findById(profile.userId).select("name profilePhoto businessProfile isActive")]);
    const isEmployeeInactive =
        profile.profileKind === "employee" &&
        (!user?.isActive || !(await BusinessTeamMember.exists({ employeeUserId: profile.userId, status: "active" })));
    const ended = !order || !user?.isActive || !(await getOwnedProductOrder(profile.userId, profile.productSlug)) || isEmployeeInactive;
    if (ended) {
        // Leaver Redirect: seamlessly route suspended/departed employee cards to company main profile
        if (profile.profileKind === "employee" && company && company.leaverRedirectEnabled !== false) {
            const ownerProfile = await DigitalProfile.findOne({ companyId: company._id, profileKind: "business", status: "active" });
            const ownerUser = ownerProfile
                ? await User.findById(ownerProfile.userId).select("name profilePhoto businessProfile isActive")
                : null;
            if (ownerProfile && ownerUser) {
                return {
                    profile: ownerProfile,
                    user: ownerUser,
                    company,
                    ended: false,
                    redirectedToCompany: true,
                    formerMemberName: user?.name || user?.businessProfile?.displayName || "Team member",
                };
            }
        }
        return { profile, company, ended: true, redirectedToCompany: false };
    }
    return { profile, user, company, ended: false, redirectedToCompany: false };
}

export async function getPublicDigitalProfile(req, res, next) {
    try {
        const { profile, user, company, ended, redirectedToCompany, formerMemberName } = await getAvailablePublicProfile(req.params.slug);
        if (req.params.businessSlug && (!company || ![company.slug, ...(company.previousSlugs || [])].includes(String(req.params.businessSlug).toLowerCase()))) return res.status(404).json({ success: false, message: "This profile is unavailable." });
        if (ended) return res.status(200).json({ success: true, data: { state: "subscription_ended" } });
        if (!profile || !user) return res.status(404).json({ success: false, message: "This profile is unavailable." });
        const source = req.query.source === "nfc" ? "nfc" : req.query.source === "qr" ? "qr" : "link";
        const sessionId = String(req.query.sessionId || "").slice(0, 100);
        const utmSource = String(req.query.utm_source || "").trim().slice(0, 80);
        const utmMedium = String(req.query.utm_medium || "").trim().slice(0, 80);
        const utmCampaign = String(req.query.utm_campaign || "").trim().slice(0, 120);
        const tagLabel = String(req.query.tag || "").trim().slice(0, 80);
        const rawReferrer = String(req.query.referrer || req.get("referer") || "").trim();
        let referrerHost = "";
        if (rawReferrer) {
            try {
                referrerHost = new URL(rawReferrer).hostname.replace(/^www\./i, "").slice(0, 120);
            } catch {
                referrerHost = rawReferrer.slice(0, 120);
            }
        }
        await DigitalProfileScan.create({
            profileId: profile._id,
            userId: profile.userId,
            source,
            sessionId,
            country: getCountry(req),
            city: getCity(req),
            deviceType: getDevice(req),
            utmSource,
            utmMedium,
            utmCampaign,
            referrer: referrerHost,
            tagLabel,
        });
        let profileData = profile.productSlug === "business-profile" ? { ...(profile.data || {}), ...(user.businessProfile || {}), slug: profile.slug } : profile.data;
        let effectiveTheme = profile.theme;
        if (profile.profileKind === "employee" && company?.themeLocked && company?.lockedDesign) {
            profileData = applyLockedDesignToData(profileData, company.lockedDesign);
            effectiveTheme = company.lockedDesign.theme || effectiveTheme;
        }
        const teamRecords = company ? await BusinessTeamMember.find({ companyId: company._id, status: "active" }).populate("employeeUserId", "businessProfile").populate("profileId", "slug status") : [];
        const publicTeam = teamRecords.filter((member) => member.profileId?.status === "active" && member.employeeUserId?.businessProfile).map((member) => ({ displayName: member.employeeUserId.businessProfile.displayName || "Team member", designation: member.designation || member.employeeUserId.businessProfile.designation || "", profilePhoto: member.employeeUserId.businessProfile.profilePhoto || "", slug: member.profileId.slug }));
        return res.status(200).json({
            success: true,
            data: {
                state: redirectedToCompany ? "redirected_to_company" : "active",
                ...(redirectedToCompany ? { formerMemberName: formerMemberName || "This team member" } : {}),
                profile: { slug: profile.slug, productSlug: profile.productSlug, profileKind: profile.profileKind, theme: effectiveTheme, language: profile.language, data: profileData },
                company,
                companyMembers: publicTeam,
            },
        });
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
        if (isHoneypotTriggered(req.body)) {
            return res.status(201).json({ success: true, message: "Thanks — your message has been sent." });
        }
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
        const eventTag = typeof req.body?.eventTag === "string"
            ? req.body.eventTag.trim().toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 80)
            : "";
        await DigitalProfileLead.create({ profileId: profile._id, userId: profile.userId, companyId: profile.companyId || null, eventTag, name: name.slice(0, 120), phone: phone.slice(0, 30), phoneCountryCode, email: email.slice(0, 254), message: message.slice(0, 2000), leadType: 1, country: getCountry(req) });
        await DigitalProfileEvent.create({ profileId: profile._id, userId: profile.userId, eventType: "lead", country: getCountry(req), city: getCity(req) });
        return res.status(201).json({ success: true, message: "Thanks — your message has been sent." });
    } catch (error) { next(error); }
}

export async function submitBrandCollabEnquiry(req, res, next) {
    try {
        if (isHoneypotTriggered(req.body)) {
            return res.status(201).json({ success: true, message: "Collab enquiry sent!" });
        }
        const { profile, ended } = await getAvailablePublicProfile(req.params.slug);
        if (ended) return res.status(410).json({ success: false, message: "This profile is no longer active." });
        if (!profile) return res.status(404).json({ success: false, message: "This profile is unavailable." });

        const brandName = String(req.body?.brandName || "").trim();
        const contactName = String(req.body?.contactName || "").trim();
        const email = String(req.body?.email || "").trim().toLowerCase();
        const phone = String(req.body?.phone || "").replace(/\D/g, "");
        const packageName = String(req.body?.packageName || "").trim();
        const budget = String(req.body?.budget || "").trim();
        const brief = String(req.body?.brief || "").trim();

        if (!brandName || (!email && !phone)) {
            return res.status(400).json({
                success: false,
                message: "Enter your brand name and either an email or phone number.",
            });
        }
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return res.status(400).json({ success: false, message: "Enter a valid email address." });
        }

        const displayName = contactName ? `${contactName} (${brandName})` : brandName;
        const messageParts = [
            packageName ? `Package: ${packageName}` : "",
            budget ? `Budget: ${budget}` : "",
            brief ? `Brief: ${brief}` : "",
        ].filter(Boolean);

        await DigitalProfileLead.create({
            profileId: profile._id,
            userId: profile.userId,
            companyId: profile.companyId || null,
            name: displayName.slice(0, 120),
            phone: phone.slice(0, 30),
            phoneCountryCode: "+91",
            email: email.slice(0, 254),
            message: (messageParts.join(" | ") || "Brand collaboration enquiry").slice(0, 2000),
            leadType: 3,
            country: getCountry(req),
        });
        await DigitalProfileEvent.create({
            profileId: profile._id,
            userId: profile.userId,
            eventType: "lead",
            eventKey: `collab:${brandName}`.slice(0, 160),
            country: getCountry(req),
            city: getCity(req),
        });

        return res.status(201).json({
            success: true,
            message: "Collab enquiry sent! The creator will get back to you shortly.",
        });
    } catch (error) { next(error); }
}

export async function exchangeDigitalProfileContact(req, res, next) {
    try {
        if (isHoneypotTriggered(req.body)) {
            return res.status(201).json({ success: true, message: "Contact shared!" });
        }
        const { profile, ended } = await getAvailablePublicProfile(req.params.slug);
        if (ended) return res.status(410).json({ success: false, message: "This profile is no longer active." });
        if (!profile) return res.status(404).json({ success: false, message: "This profile is unavailable." });

        const name = String(req.body?.name || "").trim();
        const phone = String(req.body?.phone || "").replace(/\D/g, "");
        const email = String(req.body?.email || "").trim().toLowerCase();
        const note = String(req.body?.note || "").trim();

        if (!name || (!phone && !email)) {
            return res.status(400).json({
                success: false,
                message: "Enter your name and either a phone number or email.",
            });
        }
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return res.status(400).json({ success: false, message: "Enter a valid email address." });
        }

        await DigitalProfileLead.create({
            profileId: profile._id,
            userId: profile.userId,
            companyId: profile.companyId || null,
            name: name.slice(0, 120),
            phone: phone.slice(0, 30),
            phoneCountryCode: "+91",
            email: email.slice(0, 254),
            message: (note || "Shared contact via Exchange Contact").slice(0, 2000),
            leadType: 4,
            country: getCountry(req),
        });
        await DigitalProfileEvent.create({
            profileId: profile._id,
            userId: profile.userId,
            eventType: "lead",
            eventKey: "exchange_contact",
            country: getCountry(req),
            city: getCity(req),
        });

        return res.status(201).json({
            success: true,
            message: "Thanks! Your contact details have been shared.",
        });
    } catch (error) { next(error); }
}
