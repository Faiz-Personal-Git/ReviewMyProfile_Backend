// Legacy catalog data is used only by the explicit seed script; live storefront reads MongoDB.
import { products } from "../../../src/common/productSeedData.js";
import Order from "../models/order.model.js";
import Plan from "../models/plan.model.js";
import PurchaseIntent from "../models/purchaseIntent.model.js";
import Product from "../models/product.model.js";
import { syncPackageCatalog } from "./packageCatalog.service.js";

const catalogTypes = {
    "business-card": "business_card",
    "pvc-nfc-business-card": "business_card",
    "pvc-nfc-business-card": "business_card",
    "metal-business-card": "business_card",
    "wooden-nfc-business-card": "business_card",
    "google-review-card": "google_review_card",
    "google-review-standee": "google_review_card",
    "vehicle-safety": "vehicle_safety_tag",
    "pet-safety-tags": "pet_safety_tag",
    "metal-nfc-business-card-team-pack": "business_card",
    "google-review-standee-combo": "google_review_card",
    "travel-safety-tags": "luggage_safety_tag",
    "child-safety-tags": "family_safety_tag"
};

export async function syncPhysicalCatalog() {
    await syncPackageCatalog();
    const physicalProducts = products.filter((item) => catalogTypes[item.id]);
    const productIds = [];
    for (const item of physicalProducts) {
        const images = [...new Set((item.variants || []).flatMap(({ images = [], image }) => images.length ? images : image ? [image] : []))];
        let product = await Product.findOne({ slug: item.slug });
        if (!product) {
            product = await Product.create({
                name: item.name,
                slug: item.slug,
                productType: catalogTypes[item.id],
                category: item.category || "Other",
                badge: item.badge || "",
                description: item.description || "",
                image: images[0] || "",
                images,
                price: Number(item.price),
                originalPrice: Number(item.originalPrice || item.price),
                saving: Number(item.saving || 0),
                cardQuantity: item.id === "metal-nfc-business-card-team-pack" ? 5 : 1,
                features: item.features || [],
                isActive: true
            });
        } else if (!product.images?.length) {
            product.images = images;
            if (!product.image) product.image = images[0] || "";
            await product.save();
        }
        productIds.push(product._id);
    }

    // Remove old card checkout wrappers left by earlier catalog syncs, while preserving purchased orders and pending sessions.
    const legacyCardPlans = await Plan.find({ productId: { $in: productIds }, billingType: "one_time" }).select("_id").lean();
    const legacyPlanIds = legacyCardPlans.map((plan) => plan._id);
    if (legacyPlanIds.length) {
        await Order.updateMany(
            { billingType: "one_time", planId: { $in: legacyPlanIds } },
            { $unset: { planId: "", "lineItems.$[].planId": "" } }
        );
        await PurchaseIntent.updateMany(
            { $or: [{ planId: { $in: legacyPlanIds } }, { "items.planId": { $in: legacyPlanIds } }] },
            { $unset: { planId: "", "items.$[].planId": "" } }
        );
        await Plan.deleteMany({ _id: { $in: legacyPlanIds } });
    }
}
