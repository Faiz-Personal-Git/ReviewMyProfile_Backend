import { Router } from "express";
import {
    createAdminBlog,
    createAdminBlogCategory,
    deleteAdminBlog,
    deleteAdminBlogCategory,
    listAdminBlogCategories,
    listAdminBlogs,
    updateAdminBlog,
    updateAdminBlogCategory,
    uploadAdminBlogImage,
} from "../controllers/blog.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import { authorizeSuperAdmin } from "../middlewares/role.middleware.js";
import { receiveBlogImage } from "../middlewares/blogImageUpload.middleware.js";
import { uploadLimiter } from "../middlewares/rateLimit.middleware.js";

const router = Router();
router.use(authenticate, authorizeSuperAdmin);

// Categories (must be registered before /:id)
router.get("/categories", listAdminBlogCategories);
router.post("/categories", createAdminBlogCategory);
router.patch("/categories/:id", updateAdminBlogCategory);
router.delete("/categories/:id", deleteAdminBlogCategory);

// Blog posts
router.get("/", listAdminBlogs);
router.post("/images", uploadLimiter, receiveBlogImage, uploadAdminBlogImage);
router.post("/", createAdminBlog);
router.patch("/:id", updateAdminBlog);
router.delete("/:id", deleteAdminBlog);

export default router;
