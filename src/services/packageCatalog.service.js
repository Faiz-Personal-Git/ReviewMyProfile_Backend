import Order from "../models/order.model.js";
import Package from "../models/package.model.js";
import Plan from "../models/plan.model.js";
import Product from "../models/product.model.js";
import PurchaseIntent from "../models/purchaseIntent.model.js";

const packageDefinitions = [
    { slug: "google-review-card", name: "Google Review Card", productType: "google_review_card", description: "A Google review card with a profile dashboard and insights.", price: 99, features: ["Google Review Card dashboard", "Profile editing", "Insights"] },
    { slug: "social-media-card", name: "Social Media Card", productType: "social_media_card", description: "One scannable profile for your social links and contact details.", price: 149, features: ["Social Media Card dashboard", "Editable social links", "Profile insights", "Custom profile and public QR/NFC page"] },
    { slug: "family-safety-tag", name: "Family Safety Tag", productType: "family_safety_tag", description: "Emergency and medical information for family safety.", price: 99, features: ["Personal safety profile", "QR/NFC public tag page", "Editable information and contact details"] },
    { slug: "pet-safety-tag", name: "Pet Safety Tag", productType: "pet_safety_tag", description: "Help a finder identify your pet and contact you quickly.", price: 99, features: ["Personal safety profile", "QR/NFC public tag page", "Editable information and contact details"] },
    { slug: "vehicle-safety-tag", name: "Vehicle Safety Tag", productType: "vehicle_safety_tag", description: "Let someone contact you about your vehicle.", price: 99, features: ["Personal safety profile", "QR/NFC public tag page", "Editable information and contact details"] },
    { slug: "luggage-safety-tag", name: "Luggage Safety Tag", productType: "luggage_safety_tag", description: "Help lost luggage find its way back to you.", price: 99, features: ["Personal safety profile", "QR/NFC public tag page", "Editable information and contact details"] },
    { slug: "creator-profile", name: "Creator Profile", productType: "creator_profile", description: "A customizable creator page for your content, links, media, and collaborations.", price: 99, features: ["Editable profile and content sections", "QR and NFC profile sharing", "Profile analytics", "Custom profile link"] },
    { slug: "professional-profile", name: "Professional Profile", productType: "professional_profile", description: "A digital portfolio for your experience, skills, services, and contact details.", price: 99, features: ["Editable profile and content sections", "QR and NFC profile sharing", "Profile analytics", "Custom profile link"] },
    { slug: "business-profile", name: "Business Profile", productType: "business_profile", description: "A shared company profile with individual team member profiles and dashboards.", price: 99, features: ["Editable profile and content sections", "QR and NFC profile sharing", "Profile analytics", "Custom profile link"] }
];

export async function syncPackageCatalog() {
    for (const definition of packageDefinitions) {
        const legacyProduct = await Product.findOne({ slug: definition.slug }).select("_id isActive").lean();
        const packageRecord = await Package.findOneAndUpdate(
            { slug: definition.slug },
            { $set: { name: definition.name, slug: definition.slug, productType: definition.productType, description: definition.description }, $setOnInsert: { isActive: legacyProduct?.isActive ?? true } },
            { upsert: true, new: true, runValidators: true }
        );

        const planCode = `${definition.slug}-monthly`;
        await Plan.findOneAndUpdate(
            { planCode },
            { $set: { packageId: packageRecord._id, planName: `${definition.name} Monthly`, planCode, billingType: "recurring", setupPrice: 0, recurringPrice: definition.price, billingInterval: "monthly", cardQuantity: 1, dashboardAccess: true, features: definition.features }, $unset: { productId: "" }, $setOnInsert: { isActive: true } },
            { upsert: true, new: true, runValidators: true }
        );

        if (legacyProduct) {
            await Plan.updateMany({ productId: legacyProduct._id }, { $set: { packageId: packageRecord._id }, $unset: { productId: "" } });
            await Order.updateMany({ productId: legacyProduct._id, billingType: "recurring" }, { $set: { packageId: packageRecord._id }, $unset: { productId: "" } });
            await PurchaseIntent.updateMany({ productId: legacyProduct._id }, { $set: { packageId: packageRecord._id }, $unset: { productId: "" } });
            await Product.deleteOne({ _id: legacyProduct._id });
        }
    }
}
