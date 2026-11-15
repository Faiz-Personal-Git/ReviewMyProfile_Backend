import mongoose from "mongoose";

const companyProfileSchema = new mongoose.Schema({
    ownerUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true, index: true },
    ownerOrderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true, index: true },
    companyName: { type: String, required: true, trim: true, maxlength: 160 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    logo: { type: String, default: "", trim: true },
    coverImages: { type: [String], default: [] },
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
    openingHours: { type: [mongoose.Schema.Types.Mixed], default: [] },
    socialLinks: { type: [mongoose.Schema.Types.Mixed], default: [] },
    customLinks: { type: [mongoose.Schema.Types.Mixed], default: [] },
    ctas: { type: [mongoose.Schema.Types.Mixed], default: [] },
    bookingUrl: { type: String, default: "", trim: true },
    embeds: { type: [mongoose.Schema.Types.Mixed], default: [] },
    faqs: { type: [mongoose.Schema.Types.Mixed], default: [] },
    theme: { type: String, default: "clean" },
    isActive: { type: Boolean, default: true }
}, { timestamps: true });

const CompanyProfile = mongoose.model("CompanyProfile", companyProfileSchema);
export default CompanyProfile;
