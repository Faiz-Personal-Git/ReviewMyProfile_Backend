import { createHash, randomBytes } from "node:crypto";
import mongoose from "mongoose";
import Product from "../models/product.model.js";
import Plan from "../models/plan.model.js";
import Package from "../models/package.model.js";
import PurchaseIntent from "../models/purchaseIntent.model.js";

const hashPurchaseToken = (token) => createHash("sha256").update(token).digest("hex");

export async function getCatalog(req, res, next) {
    try {
        const [products, packages] = await Promise.all([
            Product.find({ isActive: true }).sort({ name: 1 }).lean(),
            Package.find({ isActive: true }).sort({ name: 1 }).lean()
        ]);
        const packageIds = packages.map((item) => item._id);
        const plans = await Plan.find({ packageId: { $in: packageIds }, isActive: true }).sort({ recurringPrice: 1 }).lean();
        const plansByProduct = new Map();
        for (const plan of plans) {
            const key = plan.packageId.toString();
            plansByProduct.set(key, [...(plansByProduct.get(key) || []), plan]);
        }
        res.status(200).json({ success: true, data: [
            ...packages.map((item) => ({ ...item, entryType: "package", plans: plansByProduct.get(item._id.toString()) || [] })),
            ...products.map((item) => {
                const { variants = [], ...product } = item;
                const storedImages = product.images?.length ? product.images : variants.flatMap((variant) => variant.images || []);
                const image = product.image || storedImages[0] || "";
                const images = image ? [image, ...storedImages.filter((itemImage) => itemImage !== image)] : storedImages;
                return { ...product, id: product.slug, image, images, entryType: "product", plans: [] };
            })
        ] });
    } catch (error) {
        next(error);
    }
}

export async function createPurchaseIntent(req, res, next) {
    try {
        const cartItems = req.body?.items;
        if (Array.isArray(cartItems)) {
            if (!cartItems.length || cartItems.length > 20) return res.status(400).json({ success: false, message: "Your cart must contain between 1 and 20 items." });
            const items = [];
            let total = 0;
            for (const [index, requested] of cartItems.entries()) {
                const productSlug = typeof requested?.productSlug === "string" ? requested.productSlug.trim().toLowerCase() : "";
                const quantity = Number(requested?.quantity);
                const variant = typeof requested?.variant === "string" ? requested.variant.trim() : "";
                if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(productSlug) || !Number.isInteger(quantity) || quantity < 1 || quantity > 99 || variant.length > 80) return res.status(400).json({ success: false, message: `Cart item ${index + 1} is invalid.` });
                const product = await Product.findOne({ slug: productSlug, isActive: true }).lean();
                if (!product) return res.status(404).json({ success: false, message: `Cart item ${index + 1} is no longer available.` });
                const unitPrice = Number(product.price);
                if (!Number.isFinite(unitPrice) || unitPrice <= 0) return res.status(400).json({ success: false, message: `${product.name} is not available for one-time checkout.` });
                const lineTotal = unitPrice * quantity;
                if (!Number.isFinite(lineTotal) || lineTotal <= 0) return res.status(400).json({ success: false, message: `${product.name} has an invalid price.` });
                total += lineTotal;
                items.push({ productId: product._id, quantity, variant, product, unitPrice, lineTotal });
            }
            const token = randomBytes(32).toString("base64url");
            const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
            await PurchaseIntent.create({ tokenHash: hashPurchaseToken(token), productId: items[0].productId, items: items.map(({ productId, quantity, variant }) => ({ productId, quantity, variant })), expiresAt });
            return res.status(201).json({ success: true, data: {
                token, expiresAt, total,
                items: items.map(({ product, quantity, variant, unitPrice, lineTotal }) => ({ product: { name: product.name, slug: product.slug, image: product.image, price: unitPrice }, quantity, variant, total: lineTotal }))
            } });
        }
        const { planId, productSlug } = req.body || {};
        if (typeof productSlug === "string") {
            const product = await Product.findOne({ slug: productSlug.trim().toLowerCase(), isActive: true }).lean();
            if (!product || !Number.isFinite(Number(product.price)) || Number(product.price) <= 0) return res.status(404).json({ success: false, message: "This card is no longer available." });
            const token = randomBytes(32).toString("base64url");
            const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
            await PurchaseIntent.create({ tokenHash: hashPurchaseToken(token), productId: product._id, expiresAt });
            return res.status(201).json({ success: true, data: { token, expiresAt, product: { name: product.name, slug: product.slug, price: product.price }, plan: null } });
        }
        if (!mongoose.isValidObjectId(planId)) return res.status(400).json({ success: false, message: "Choose an available package or card." });
        const plan = await Plan.findOne({ _id: planId, isActive: true }).lean();
        if (!plan) return res.status(404).json({ success: false, message: "This package is no longer available." });
        const packageRecord = plan.packageId ? await Package.findOne({ _id: plan.packageId, isActive: true }).lean() : null;
        const legacyProduct = !packageRecord && plan.productId ? await Product.findOne({ _id: plan.productId, isActive: true }).lean() : null;
        const planOwner = packageRecord || legacyProduct;
        if (!planOwner) return res.status(404).json({ success: false, message: "This package is no longer available." });
        const amount = plan.billingType === "recurring" ? plan.recurringPrice : plan.setupPrice;
        if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ success: false, message: "This offer is not configured for checkout." });

        const token = randomBytes(32).toString("base64url");
        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
        await PurchaseIntent.create({ tokenHash: hashPurchaseToken(token), ...(packageRecord ? { packageId: packageRecord._id } : { productId: legacyProduct._id }), planId: plan._id, expiresAt });
        return res.status(201).json({
            success: true,
            data: { token, expiresAt, product: { name: planOwner.name, slug: planOwner.slug }, plan: { name: plan.planName, billingType: plan.billingType, price: amount, billingInterval: plan.billingInterval, features: plan.features } }
        });
    } catch (error) { next(error); }
}

export async function claimPurchaseIntent(req, res, next) {
    try {
        const { token } = req.body || {};
        if (typeof token !== "string" || token.length < 32 || token.length > 100) return res.status(400).json({ success: false, message: "Purchase session is invalid or expired." });
        const intent = await PurchaseIntent.findOneAndUpdate(
            { tokenHash: hashPurchaseToken(token), status: { $in: ["pending", "checkout_created", "completed"] }, expiresAt: { $gt: new Date() }, $or: [{ userId: null, status: "pending" }, { userId: req.user.id }] },
            { $set: { userId: req.user.id } }, { new: true }
        ).populate("productId", "name slug price image productType description").populate("packageId", "name slug productType description").populate("planId", "planName billingType setupPrice recurringPrice billingInterval features").populate("items.productId", "name slug price image productType description variants").populate("items.planId", "planName billingType setupPrice recurringPrice billingInterval features");
        if (!intent) return res.status(404).json({ success: false, message: "Purchase session is invalid, expired, or already used by another account." });
        return res.status(200).json({ success: true, data: { status: intent.status, product: intent.productId || intent.packageId, plan: intent.planId, items: intent.items || [] } });
    } catch (error) { next(error); }
}

export async function getPurchaseIntent(req, res, next) {
    try {
        const { token } = req.params;
        if (typeof token !== "string" || token.length < 32 || token.length > 100) return res.status(400).json({ success: false, message: "Purchase session is invalid or expired." });
        const intent = await PurchaseIntent.findOne({ tokenHash: hashPurchaseToken(token), userId: req.user.id, expiresAt: { $gt: new Date() }, status: { $in: ["pending", "checkout_created", "completed"] } })
            .populate("productId", "name slug productType description image price features")
            .populate("packageId", "name slug productType description")
            .populate("planId", "planName billingType setupPrice recurringPrice billingInterval features")
            .populate("items.productId", "name slug productType description image price features variants")
            .populate("items.planId", "planName billingType setupPrice recurringPrice billingInterval features");
        if (!intent) return res.status(404).json({ success: false, message: "Purchase session is invalid, expired, or unavailable." });
        const items = (intent.items || []).map((item) => ({ product: item.productId, plan: item.planId, quantity: item.quantity, variant: item.variant }));
        const subtotal = items.length
            ? items.reduce((sum, item) => sum + Number(item.product?.price || item.plan?.setupPrice || 0) * Number(item.quantity || 1), 0)
            : Number(intent.productId?.price || intent.planId?.setupPrice || 0);
        return res.status(200).json({ success: true, data: {
            status: intent.status, product: intent.productId || intent.packageId, plan: intent.planId, items,
            couponEligible: !intent.planId && !intent.packageId && (intent.items || []).every((item) => !item.planId),
            subtotal, discountAmount: Number(intent.discountAmount || 0), totalAmount: Math.max(0, subtotal - Number(intent.discountAmount || 0)),
            coupon: intent.couponCode ? { code: intent.couponCode, discountAmount: Number(intent.discountAmount || 0) } : null
        } });
    } catch (error) { next(error); }
}
