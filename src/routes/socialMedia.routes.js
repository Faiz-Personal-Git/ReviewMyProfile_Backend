import { Router } from "express";
import { getProductPlanHistory } from "../controllers/googleReviewAnalytics.controller.js";
import { getSocialMediaDashboard, getSocialMediaInsights, placeSocialMediaOrder, saveSocialMediaSetup } from "../controllers/socialMedia.controller.js";
import { cancelSocialMediaSubscription } from "../controllers/payment.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";

const router = Router();
router.use(authenticate);
router.get("/dashboard", getSocialMediaDashboard);
router.put("/setup", saveSocialMediaSetup);
router.post("/order", placeSocialMediaOrder);
router.get("/insights", getSocialMediaInsights);
router.get("/plan", (req, res, next) => { req.params.productSlug = "social-media-card"; return getProductPlanHistory(req, res, next); });
router.post("/plan/cancel", cancelSocialMediaSubscription);
export default router;
