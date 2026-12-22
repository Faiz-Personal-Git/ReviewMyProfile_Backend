import { Router } from "express";
import { getPublicBlog, listPublicBlogs } from "../controllers/blog.controller.js";
import { publicReadLimiter } from "../middlewares/rateLimit.middleware.js";

const router = Router();
router.get("/", publicReadLimiter, listPublicBlogs);
router.get("/:slug", publicReadLimiter, getPublicBlog);
export default router;
