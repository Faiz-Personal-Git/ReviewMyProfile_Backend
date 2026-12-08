import mongoose from "mongoose";
import Product from "../models/product.model.js";
import Order from "../models/order.model.js";
import PurchaseIntent from "../models/purchaseIntent.model.js";
import sharp from "sharp";
import { randomBytes } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const imageDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../uploads/products");

const productTypes = ["google_review_card", "business_card", "personal_card", "family_safety_tag", "pet_safety_tag", "vehicle_safety_tag", "luggage_safety_tag"];
const fields = ["name", "slug", "productType", "category", "badge", "description", "image", "images", "price", "originalPrice", "saving", "cardQuantity", "features", "isActive"];

function productInput(body = {}) {
    const input = {};
    for (const key of fields) if (body[key] !== undefined) input[key] = body[key];
    if (input.name !== undefined) input.name = String(input.name).trim();
    if (input.slug !== undefined) input.slug = String(input.slug).trim().toLowerCase();
    if (input.slug !== undefined && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(input.slug)) throw Object.assign(new Error("Use lowercase letters, numbers and hyphens for the product URL."), { statusCode: 400 });
    if (input.name !== undefined && !input.name) throw Object.assign(new Error("Product name is required."), { statusCode: 400 });
    if (input.productType !== undefined && !productTypes.includes(input.productType)) throw Object.assign(new Error("Choose a valid product type."), { statusCode: 400 });
    for (const key of ["category", "badge", "description", "image"]) {
        if (input[key] !== undefined) input[key] = String(input[key]).trim();
    }
    if (input.category?.length > 80 || input.badge?.length > 60 || input.description?.length > 2000) throw Object.assign(new Error("Category, badge or description exceeds its allowed length."), { statusCode: 400 });
    if (input.images !== undefined) {
        if (!Array.isArray(input.images) || input.images.length > 30 || input.images.some((item) => typeof item !== "string" || item.trim().length > 1000)) throw Object.assign(new Error("Add up to 30 valid image paths."), { statusCode: 400 });
        input.images = input.images.map((item) => item.trim()).filter(Boolean);
        input.image = input.image || input.images[0] || "";
    }
    if (input.features !== undefined) {
        if (!Array.isArray(input.features) || input.features.length > 30 || input.features.some((item) => typeof item !== "string" || item.length > 300)) throw Object.assign(new Error("Add up to 30 valid product features."), { statusCode: 400 });
        input.features = input.features.map((item) => item.trim()).filter(Boolean);
    }
    for (const key of ["price", "originalPrice", "saving", "cardQuantity"]) {
        if (input[key] !== undefined) {
            input[key] = Number(input[key]);
            if (!Number.isFinite(input[key]) || input[key] < 0 || (key === "cardQuantity" && input[key] < 1)) throw Object.assign(new Error(`Enter a valid ${key}.`), { statusCode: 400 });
        }
    }
    if (input.isActive !== undefined && typeof input.isActive !== "boolean") throw Object.assign(new Error("Product visibility must be true or false."), { statusCode: 400 });
    return input;
}

const sendProduct = (product) => {
    const { variants = [], ...data } = product;
    const storedImages = data.images?.length ? data.images : variants.flatMap((variant) => variant.images || []);
    const image = product.image || storedImages[0] || "";
    const images = image ? [image, ...storedImages.filter((itemImage) => itemImage !== image)] : storedImages;
    return {
    ...data,
    id: product.slug,
    image,
    images
}; };

export async function listAdminProducts(req, res, next) {
    try {
        const products = await Product.find({}).sort({ updatedAt: -1, name: 1 }).lean();
        res.json({ success: true, data: products.map(sendProduct) });
    } catch (error) { next(error); }
}

export async function createAdminProduct(req, res, next) {
    try {
        const input = productInput(req.body);
        const product = await Product.create(input);
        res.status(201).json({ success: true, message: "Product created.", data: sendProduct(product.toObject()) });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ success: false, message: "That product URL is already in use." });
        if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
        next(error);
    }
}

export async function updateAdminProduct(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid product ID." });
        const input = productInput(req.body);
        if (!Object.keys(input).length) return res.status(400).json({ success: false, message: "Provide product details to update." });
        const product = await Product.findByIdAndUpdate(req.params.id, { $set: input }, { new: true, runValidators: true }).lean();
        if (!product) return res.status(404).json({ success: false, message: "Product not found." });
        res.json({ success: true, message: "Product updated.", data: sendProduct(product) });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ success: false, message: "That product URL is already in use." });
        if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
        next(error);
    }
}

export async function uploadAdminProductImages(req, res, next) {
    const savedPaths = [];
    try {
        if (!req.files?.length) return res.status(400).json({ success: false, message: "Choose one or more product images to upload." });
        await mkdir(imageDirectory, { recursive: true });
        const images = [];
        for (const file of req.files) {
            const converted = await sharp(file.buffer, { limitInputPixels: 40_000_000 })
                .rotate().resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true })
                .webp({ quality: 84, effort: 4 }).toBuffer();
            const filename = `${randomBytes(16).toString("hex")}.webp`;
            const absolutePath = path.join(imageDirectory, filename);
            await writeFile(absolutePath, converted, { flag: "wx" });
            savedPaths.push(absolutePath);
            images.push(`/uploads/products/${filename}`);
        }
        return res.status(201).json({ success: true, message: "Product images uploaded.", data: { images } });
    } catch (error) {
        await Promise.all(savedPaths.map((savedPath) => unlink(savedPath).catch(() => {})));
        if (/unsupported image format|Input buffer contains|pixel limit/i.test(error.message || "")) {
            return res.status(400).json({ success: false, message: "An image could not be processed. Choose a valid JPG, PNG, or WebP file." });
        }
        next(error);
    }
}

export async function deleteAdminProduct(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid product ID." });
        const product = await Product.findById(req.params.id);
        if (!product) return res.status(404).json({ success: false, message: "Product not found." });
        const [orders, intents] = await Promise.all([
            Order.exists({ $or: [{ productId: product._id }, { "lineItems.productId": product._id }] }),
            PurchaseIntent.exists({ $or: [{ productId: product._id }, { "items.productId": product._id }] })
        ]);
        if (orders || intents) {
            product.isActive = false;
            await product.save();
            return res.json({ success: true, message: "Product archived because it has purchase history.", data: sendProduct(product.toObject()) });
        }
        await product.deleteOne();
        return res.json({ success: true, message: "Product deleted." });
    } catch (error) { next(error); }
}
