import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware.js";
import { authorizeSuperAdmin } from "../middlewares/role.middleware.js";
import { createAdminCoupon, deleteAdminCoupon, listAdminCoupons, updateAdminCoupon } from "../controllers/adminCoupon.controller.js";

const router = Router();
router.use(authenticate, authorizeSuperAdmin);
router.get("/", listAdminCoupons);
router.post("/", createAdminCoupon);
router.patch("/:id", updateAdminCoupon);
router.delete("/:id", deleteAdminCoupon);
export default router;
