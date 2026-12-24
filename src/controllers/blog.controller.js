import mongoose from "mongoose";
import sharp from "sharp";
import { randomBytes } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Blog from "../models/blog.model.js";
import BlogCategory from "../models/blogCategory.model.js";

const imageDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../uploads/blogs");
const imagePathPattern = /^\/uploads\/blogs\/[a-f\d]{32}\.webp$/i;

const DEFAULT_CATEGORIES = [
    {
        name: "Journal",
        slug: "journal",
        description: "Stories, ideas and updates from Blinq.",
        status: "active",
    },
    {
        name: "Guides",
        slug: "guides",
        description: "Helpful setup, networking and product guides.",
        status: "active",
    },
    {
        name: "Blogs",
        slug: "blogs",
        description: "Articles, insights and best practices.",
        status: "active",
    },
];

let defaultSeedAttempted = false;

async function ensureDefaultBlogCategories() {
    if (defaultSeedAttempted) return;
    defaultSeedAttempted = true;
    try {
        const count = await BlogCategory.estimatedDocumentCount();
        if (count === 0) {
            await BlogCategory.insertMany(DEFAULT_CATEGORIES, { ordered: false }).catch(() => {});
        }
    } catch {
        defaultSeedAttempted = false;
    }
}

function slugBase(value, fallback = "blog") {
    return (
        String(value || "")
            .normalize("NFKD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase()
            .trim()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "")
            .slice(0, 160) || fallback
    );
}

async function uniqueSlug(title, excludeId = null) {
    const base = slugBase(title);
    let slug = base;
    let suffix = 2;
    while (await Blog.exists({ slug, ...(excludeId ? { _id: { $ne: excludeId } } : {}) })) {
        const ending = `-${suffix++}`;
        slug = `${base.slice(0, 180 - ending.length)}${ending}`;
    }
    return slug;
}

function categoryInput(body = {}, { partial = false } = {}) {
    const input = {};
    for (const field of ["name", "slug", "description", "status"]) {
        if (body[field] !== undefined) input[field] = body[field];
    }
    if (!partial || input.name !== undefined) {
        input.name = typeof input.name === "string" ? input.name.trim() : "";
        if (!input.name || input.name.length > 100) {
            throw Object.assign(new Error("Enter a category name up to 100 characters."), { statusCode: 400 });
        }
    }
    if (!partial || input.slug !== undefined) {
        const rawSlug = typeof input.slug === "string" && input.slug.trim() ? input.slug : input.name;
        input.slug = slugBase(rawSlug, "category").slice(0, 100);
        if (!input.slug) {
            throw Object.assign(new Error("Enter a valid URL slug."), { statusCode: 400 });
        }
    }
    if (input.description !== undefined) {
        if (typeof input.description !== "string" || input.description.trim().length > 300) {
            throw Object.assign(new Error("Description must be 300 characters or fewer."), { statusCode: 400 });
        }
        input.description = input.description.trim();
    }
    if (input.status !== undefined) {
        if (!["active", "archived"].includes(input.status)) {
            throw Object.assign(new Error("Status must be active or archived."), { statusCode: 400 });
        }
    }
    return input;
}

function blogInput(body = {}, { partial = false } = {}) {
    const input = {};
    for (const field of ["title", "description", "tagline", "image", "isActive", "isArchived", "keywords", "category", "publishDate"]) {
        if (body[field] !== undefined) input[field] = body[field];
    }
    if (!partial || input.title !== undefined) {
        input.title = typeof input.title === "string" ? input.title.trim() : "";
        if (!input.title || input.title.length > 180) throw Object.assign(new Error("Enter a blog title up to 180 characters."), { statusCode: 400 });
    }
    if (!partial || input.description !== undefined) {
        input.description = typeof input.description === "string" ? input.description.trim() : "";
        if (!input.description || input.description.length > 30000) throw Object.assign(new Error("Enter a blog description up to 30,000 characters."), { statusCode: 400 });
        const plainDescription = input.description.replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;|&#xA0;/gi, " ").trim();
        if (!plainDescription) throw Object.assign(new Error("Enter the blog description."), { statusCode: 400 });
    }
    if (input.tagline !== undefined) {
        if (typeof input.tagline !== "string" || input.tagline.trim().length > 240) throw Object.assign(new Error("Tagline must be 240 characters or fewer."), { statusCode: 400 });
        input.tagline = input.tagline.trim();
    }
    if (input.image !== undefined) {
        if (typeof input.image !== "string" || (input.image.trim() && !imagePathPattern.test(input.image.trim()))) throw Object.assign(new Error("Upload a valid blog image."), { statusCode: 400 });
        input.image = input.image.trim();
    }
    if (input.keywords !== undefined) {
        const keywords = Array.isArray(input.keywords) ? input.keywords : typeof input.keywords === "string" ? input.keywords.split(",") : null;
        if (!keywords || keywords.length > 30 || keywords.some((word) => typeof word !== "string" || word.trim().length > 80)) throw Object.assign(new Error("Add up to 30 keywords, each 80 characters or fewer."), { statusCode: 400 });
        input.keywords = [...new Set(keywords.map((word) => word.trim()).filter(Boolean))];
    }
    if (input.category !== undefined) {
        if (!input.category) {
            input.category = null;
        } else if (!mongoose.isValidObjectId(input.category)) {
            throw Object.assign(new Error("Select a valid blog category."), { statusCode: 400 });
        }
    }
    if (input.publishDate !== undefined) {
        if (!input.publishDate) {
            input.publishDate = null;
        } else {
            const parsed = new Date(input.publishDate);
            if (Number.isNaN(parsed.getTime())) {
                throw Object.assign(new Error("Enter a valid publish date."), { statusCode: 400 });
            }
            input.publishDate = parsed;
        }
    }
    if (input.isActive !== undefined && typeof input.isActive !== "boolean") throw Object.assign(new Error("Blog visibility must be enabled or disabled."), { statusCode: 400 });
    if (input.isArchived !== undefined && typeof input.isArchived !== "boolean") throw Object.assign(new Error("Archive state must be a boolean."), { statusCode: 400 });
    return input;
}

function removeUploadedImage(image) {
    if (!imagePathPattern.test(image || "")) return Promise.resolve();
    return unlink(path.join(imageDirectory, path.basename(image))).catch(() => {});
}

// ===== Admin Categories =====
export async function listAdminBlogCategories(req, res, next) {
    try {
        await ensureDefaultBlogCategories();
        const categories = await BlogCategory.find({}).sort({ createdAt: 1 }).lean();
        return res.json({ success: true, data: categories });
    } catch (error) {
        return next(error);
    }
}

export async function createAdminBlogCategory(req, res, next) {
    try {
        const input = categoryInput(req.body);
        const category = await BlogCategory.create(input);
        return res.status(201).json({ success: true, message: "Category created.", data: category });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ success: false, message: "A category with this URL slug already exists." });
        if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
        return next(error);
    }
}

export async function updateAdminBlogCategory(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid category ID." });
        const current = await BlogCategory.findById(req.params.id);
        if (!current) return res.status(404).json({ success: false, message: "Category not found." });
        const input = categoryInput(req.body, { partial: true });
        if (!Object.keys(input).length) return res.status(400).json({ success: false, message: "Provide category details to update." });
        Object.assign(current, input);
        await current.save();
        return res.json({ success: true, message: "Category updated.", data: current });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ success: false, message: "A category with this URL slug already exists." });
        if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
        return next(error);
    }
}

export async function deleteAdminBlogCategory(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid category ID." });
        const category = await BlogCategory.findByIdAndDelete(req.params.id);
        if (!category) return res.status(404).json({ success: false, message: "Category not found." });
        await Blog.updateMany({ category: category._id }, { $set: { category: null } });
        return res.json({ success: true, message: "Category deleted." });
    } catch (error) {
        return next(error);
    }
}

// ===== Admin Blogs =====
export async function listAdminBlogs(req, res, next) {
    try {
        const blogs = await Blog.find({})
            .populate("category", "name slug status")
            .sort({ updatedAt: -1 })
            .lean();
        return res.json({ success: true, data: blogs });
    } catch (error) {
        return next(error);
    }
}

export async function createAdminBlog(req, res, next) {
    try {
        const input = blogInput(req.body);
        if (input.isActive !== false && !input.publishDate) {
            input.publishDate = new Date();
        }
        const blog = await Blog.create({ ...input, slug: await uniqueSlug(input.title) });
        const populated = await Blog.findById(blog._id).populate("category", "name slug status").lean();
        return res.status(201).json({ success: true, message: "Blog created.", data: populated });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ success: false, message: "A blog with that title already exists. Change the title and try again." });
        if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
        return next(error);
    }
}

export async function updateAdminBlog(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid blog ID." });
        const current = await Blog.findById(req.params.id);
        if (!current) return res.status(404).json({ success: false, message: "Blog not found." });
        const input = blogInput(req.body, { partial: true });
        if (!Object.keys(input).length) return res.status(400).json({ success: false, message: "Provide blog details to update." });
        const previousImage = current.image;
        Object.assign(current, input);
        if (input.title !== undefined) current.slug = await uniqueSlug(input.title, current._id);
        if (input.isActive === true && !current.publishDate) current.publishDate = new Date();
        await current.save();
        if (input.image !== undefined && previousImage && previousImage !== current.image) await removeUploadedImage(previousImage);
        const populated = await Blog.findById(current._id).populate("category", "name slug status").lean();
        return res.json({ success: true, message: "Blog updated.", data: populated });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ success: false, message: "A blog with that title already exists. Change the title and try again." });
        if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
        return next(error);
    }
}

export async function deleteAdminBlog(req, res, next) {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ success: false, message: "Invalid blog ID." });
        const blog = await Blog.findByIdAndDelete(req.params.id);
        if (!blog) return res.status(404).json({ success: false, message: "Blog not found." });
        await removeUploadedImage(blog.image);
        return res.json({ success: true, message: "Blog deleted." });
    } catch (error) {
        return next(error);
    }
}

export async function uploadAdminBlogImage(req, res, next) {
    let absolutePath = "";
    try {
        if (!req.file?.buffer) return res.status(400).json({ success: false, message: "Choose a blog image to upload." });
        const converted = await sharp(req.file.buffer, { limitInputPixels: 40_000_000 })
            .rotate()
            .resize({ width: 2000, height: 1600, fit: "inside", withoutEnlargement: true })
            .webp({ quality: 84, effort: 4 })
            .toBuffer();
        await mkdir(imageDirectory, { recursive: true });
        const filename = `${randomBytes(16).toString("hex")}.webp`;
        absolutePath = path.join(imageDirectory, filename);
        await writeFile(absolutePath, converted, { flag: "wx" });
        return res.status(201).json({ success: true, message: "Blog image uploaded.", data: { image: `/uploads/blogs/${filename}` } });
    } catch (error) {
        if (absolutePath) await unlink(absolutePath).catch(() => {});
        if (/unsupported image format|Input buffer contains|pixel limit/i.test(error.message || "")) return res.status(400).json({ success: false, message: "Choose a valid JPG, PNG, or WebP image." });
        return next(error);
    }
}

// ===== Public Endpoints =====
export async function listPublicBlogCategories(req, res, next) {
    try {
        await ensureDefaultBlogCategories();
        const categories = await BlogCategory.find({ status: "active" })
            .select("name slug description")
            .sort({ createdAt: 1 })
            .lean();
        return res.json({ success: true, data: categories });
    } catch (error) {
        return next(error);
    }
}

export async function listPublicBlogs(req, res, next) {
    try {
        const filter = { isActive: true, isArchived: { $ne: true } };
        const categorySlug = String(req.query.category || "").trim().toLowerCase();
        if (categorySlug) {
            const cat = await BlogCategory.findOne({ slug: categorySlug, status: "active" }).select("_id").lean();
            if (categorySlug === "blogs") {
                filter.$or = [{ category: null }, ...(cat ? [{ category: cat._id }] : [])];
            } else {
                if (!cat) return res.json({ success: true, data: [] });
                filter.category = cat._id;
            }
        }
        const blogs = await Blog.find(filter)
            .populate("category", "name slug")
            .select("title slug description keywords tagline image category publishDate createdAt updatedAt")
            .sort({ publishDate: -1, createdAt: -1 })
            .lean();
        return res.json({ success: true, data: blogs });
    } catch (error) {
        return next(error);
    }
}

export async function getPublicBlog(req, res, next) {
    try {
        const blog = await Blog.findOne({
            slug: String(req.params.slug || "").toLowerCase(),
            isActive: true,
            isArchived: { $ne: true },
        })
            .populate("category", "name slug")
            .select("title slug description keywords tagline image category publishDate createdAt updatedAt")
            .lean();
        if (!blog) return res.status(404).json({ success: false, message: "This blog could not be found." });
        return res.json({ success: true, data: blog });
    } catch (error) {
        return next(error);
    }
}
