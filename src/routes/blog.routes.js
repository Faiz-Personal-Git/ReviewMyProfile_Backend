import { Router } from "express";
import { getPublicBlog, listPublicBlogs } from "../controllers/blog.controller.js";

const router = Router();
router.get("/", listPublicBlogs);
router.get("/:slug", getPublicBlog);
export default router;
