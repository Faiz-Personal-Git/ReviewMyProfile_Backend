import mongoose from "mongoose";
import { configuration } from "../config/configuration.js";
import Product from "../models/product.model.js";
import Plan from "../models/plan.model.js";

if (!configuration.mongoUri) throw new Error("MONGODB_URI is required to seed the initial catalog.");

await mongoose.connect(configuration.mongoUri);
try {
    const product = await Product.findOneAndUpdate(
        { slug: "google-review-card" },
        {
            $set: {
                name: "Google Review Card",
                slug: "google-review-card",
                productType: "google_review_card",
                description: "A Google review card with a profile dashboard and insights.",
                isActive: true
            }
        },
        { upsert: true, new: true, runValidators: true }
    );
    const plan = await Plan.findOneAndUpdate(
        { planCode: "google-review-card-monthly" },
        {
            $set: {
                productId: product._id,
                planName: "Google Review Card Monthly",
                planCode: "google-review-card-monthly",
                billingType: "recurring",
                setupPrice: 0,
                recurringPrice: 99,
                billingInterval: "monthly",
                cardQuantity: 1,
                dashboardAccess: true,
                features: ["Google Review Card dashboard", "Profile editing", "Insights"],
                isActive: true
            }
        },
        { upsert: true, new: true, runValidators: true }
    );
    console.log(`Seeded ${product.name} (${product._id}) and ${plan.planName} at ₹${plan.recurringPrice}/month.`);

    const socialProduct = await Product.findOneAndUpdate(
        { slug: "social-media-card" },
        {
            $set: {
                name: "Social Media Card",
                slug: "social-media-card",
                productType: "social_media_card",
                description: "One scannable profile for your social links and contact details.",
                isActive: true
            }
        },
        { upsert: true, new: true, runValidators: true }
    );
    const socialPlan = await Plan.findOneAndUpdate(
        { planCode: "social-media-card-monthly" },
        {
            $set: {
                productId: socialProduct._id,
                planName: "Social Media Card Monthly",
                planCode: "social-media-card-monthly",
                billingType: "recurring",
                setupPrice: 0,
                recurringPrice: 149,
                billingInterval: "monthly",
                cardQuantity: 1,
                dashboardAccess: true,
                features: ["Social Media Card dashboard", "Editable social links", "Profile insights", "Custom profile and public QR/NFC page"],
                isActive: true
            }
        },
        { upsert: true, new: true, runValidators: true }
    );
    console.log(`Seeded ${socialProduct.name} (${socialProduct._id}) and ${socialPlan.planName} at ₹${socialPlan.recurringPrice}/month.`);

    const safetyProducts = [
        { slug: "family-safety-tag", productType: "family_safety_tag", name: "Family Safety Tag", description: "Emergency and medical information for family safety." },
        { slug: "pet-safety-tag", productType: "pet_safety_tag", name: "Pet Safety Tag", description: "Help a finder identify your pet and contact you quickly." },
        { slug: "vehicle-safety-tag", productType: "vehicle_safety_tag", name: "Vehicle Safety Tag", description: "Let someone contact you about your vehicle." },
        { slug: "luggage-safety-tag", productType: "luggage_safety_tag", name: "Luggage Safety Tag", description: "Help lost luggage find its way back to you." }
    ];
    for (const item of safetyProducts) {
        const safetyProduct = await Product.findOneAndUpdate(
            { slug: item.slug },
            { $set: { ...item, isActive: true } },
            { upsert: true, new: true, runValidators: true }
        );
        const safetyPlan = await Plan.findOneAndUpdate(
            { planCode: `${item.slug}-monthly` },
            {
                $set: {
                    productId: safetyProduct._id,
                    planName: `${item.name} Monthly`,
                    planCode: `${item.slug}-monthly`,
                    billingType: "recurring",
                    setupPrice: 0,
                    recurringPrice: 99,
                    billingInterval: "monthly",
                    cardQuantity: 1,
                    dashboardAccess: true,
                    features: ["Personal safety profile", "QR/NFC public tag page", "Editable information and contact details"],
                    isActive: true
                }
            },
            { upsert: true, new: true, runValidators: true }
        );
        console.log(`Seeded ${safetyProduct.name} (${safetyProduct._id}) and ${safetyPlan.planName} at ₹${safetyPlan.recurringPrice}/month.`);
    }

    const profileProducts = [
        { slug: "creator-profile", productType: "creator_profile", name: "Creator Profile", description: "A customizable creator page for your content, links, media, and collaborations." },
        { slug: "professional-profile", productType: "professional_profile", name: "Professional Profile", description: "A digital portfolio for your experience, skills, services, and contact details." },
        { slug: "business-profile", productType: "business_profile", name: "Business Profile", description: "A shared company profile with individual team member profiles and dashboards." }
    ];
    for (const item of profileProducts) {
        const profileProduct = await Product.findOneAndUpdate({ slug: item.slug }, { $set: { ...item, isActive: true } }, { upsert: true, new: true, runValidators: true });
        const profilePlan = await Plan.findOneAndUpdate(
            { planCode: `${item.slug}-monthly` },
            { $set: { productId: profileProduct._id, planName: `${item.name} Monthly`, planCode: `${item.slug}-monthly`, billingType: "recurring", setupPrice: 0, recurringPrice: 99, billingInterval: "monthly", cardQuantity: 1, dashboardAccess: true, features: ["Editable profile and content sections", "QR and NFC profile sharing", "Profile analytics", "Custom profile link"] , isActive: true } },
            { upsert: true, new: true, runValidators: true }
        );
        console.log(`Seeded ${profileProduct.name} (${profileProduct._id}) and ${profilePlan.planName} at ₹${profilePlan.recurringPrice}/month.`);
    }
} finally {
    await mongoose.disconnect();
}
