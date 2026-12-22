import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware.js";
import { authorizeSuperAdmin } from "../middlewares/role.middleware.js";
import { createAdminProduct, deleteAdminProduct, listAdminProducts, updateAdminProduct, uploadAdminProductImages } from "../controllers/adminProduct.controller.js";
import { receiveProductImages } from "../middlewares/productImageUpload.middleware.js";
import { uploadLimiter } from "../middlewares/rateLimit.middleware.js";

const router = Router();
router.use(authenticate, authorizeSuperAdmin);
router.get("/", listAdminProducts);
router.post("/", createAdminProduct);
router.post("/images", uploadLimiter, receiveProductImages, uploadAdminProductImages);
router.patch("/:id", updateAdminProduct);
router.delete("/:id", deleteAdminProduct);
export default router;
