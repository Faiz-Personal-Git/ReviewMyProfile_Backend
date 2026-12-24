import { Router } from "express";
import {
    getPublicBlog,
    listPublicBlogCategories,
    listPublicBlogs,
} from "../controllers/blog.controller.js";
import { publicReadLimiter } from "../middlewares/rateLimit.middleware.js";

const router = Router();
router.get("/categories", publicReadLimiter, listPublicBlogCategories);
router.get("/", publicReadLimiter, listPublicBlogs);
router.get("/:slug", publicReadLimiter, getPublicBlog);
export default router;
