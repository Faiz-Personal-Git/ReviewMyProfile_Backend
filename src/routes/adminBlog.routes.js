import { Router } from "express";
import { createAdminBlog, deleteAdminBlog, listAdminBlogs, updateAdminBlog, uploadAdminBlogImage } from "../controllers/blog.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import { authorizeSuperAdmin } from "../middlewares/role.middleware.js";
import { receiveBlogImage } from "../middlewares/blogImageUpload.middleware.js";
import { uploadLimiter } from "../middlewares/rateLimit.middleware.js";

const router = Router();
router.use(authenticate, authorizeSuperAdmin);
router.get("/", listAdminBlogs);
router.post("/images", uploadLimiter, receiveBlogImage, uploadAdminBlogImage);
router.post("/", createAdminBlog);
router.patch("/:id", updateAdminBlog);
router.delete("/:id", deleteAdminBlog);
export default router;
