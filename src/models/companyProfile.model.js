import mongoose from "mongoose";
import { protectContactData } from "../utils/contactDataEncryption.js";

const companyProfileSchema = new mongoose.Schema({
    ownerUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true, index: true },
    ownerOrderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true, index: true },
    companyName: { type: String, required: true, trim: true, maxlength: 160 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    previousSlugs: { type: [String], default: [] },
    logo: { type: String, default: "", trim: true },
    coverImages: { type: [String], default: [] },
    tagline: { type: String, default: "", trim: true, maxlength: 300 },
    about: { type: String, default: "", trim: true, maxlength: 5000 },
    description: { type: String, default: "", trim: true, maxlength: 5000 },
    services: { type: [mongoose.Schema.Types.Mixed], default: [] },
    products: { type: [mongoose.Schema.Types.Mixed], default: [] },
    gallery: { type: [mongoose.Schema.Types.Mixed], default: [] },
    videos: { type: [mongoose.Schema.Types.Mixed], default: [] },
    articles: { type: [mongoose.Schema.Types.Mixed], default: [] },
    testimonials: { type: [mongoose.Schema.Types.Mixed], default: [] },
    contact: { type: mongoose.Schema.Types.Mixed, default: {} },
    location: { type: mongoose.Schema.Types.Mixed, default: {} },
    serviceAreas: { type: [String], default: [] },
    mapEmbed: { type: String, default: "", trim: true, maxlength: 4000 },
    mapUrl: { type: String, default: "", trim: true, maxlength: 1000 },
    directionsUrl: { type: String, default: "", trim: true, maxlength: 1000 },
    openingHours: { type: [mongoose.Schema.Types.Mixed], default: [] },
    socialLinks: { type: [mongoose.Schema.Types.Mixed], default: [] },
    customLinks: { type: [mongoose.Schema.Types.Mixed], default: [] },
    ctas: { type: [mongoose.Schema.Types.Mixed], default: [] },
    bookingUrl: { type: String, default: "", trim: true },
    embeds: { type: [mongoose.Schema.Types.Mixed], default: [] },
    faqs: { type: [mongoose.Schema.Types.Mixed], default: [] },
    documents: { type: [mongoose.Schema.Types.Mixed], default: [] },
    theme: { type: String, default: "clean" },
    themeLocked: { type: Boolean, default: false },
    lockedDesign: { type: mongoose.Schema.Types.Mixed, default: null },
    defaultMemberPermissions: {
        canEditDesign: { type: Boolean, default: true },
        canEditBio: { type: Boolean, default: true },
        canEditContact: { type: Boolean, default: true },
        canEditLinks: { type: Boolean, default: true },
    },
    leaverRedirectEnabled: { type: Boolean, default: true },
    isActive: { type: Boolean, default: true }
}, { timestamps: true });

protectContactData(companyProfileSchema);

const CompanyProfile = mongoose.model("CompanyProfile", companyProfileSchema);
export default CompanyProfile;
