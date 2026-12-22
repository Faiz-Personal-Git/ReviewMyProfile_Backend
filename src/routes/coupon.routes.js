import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware.js";
import { couponLimiter } from "../middlewares/rateLimit.middleware.js";
import { applyCoupon, removeCoupon } from "../controllers/coupon.controller.js";

const router = Router();
router.post("/purchase-intents/:token/apply", authenticate, couponLimiter, applyCoupon);
router.delete("/purchase-intents/:token/apply", authenticate, couponLimiter, removeCoupon);
export default router;
