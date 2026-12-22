import { Router } from "express";
import { getProductPlanHistory } from "../controllers/googleReviewAnalytics.controller.js";
import { checkSocialSlugAvailability, getSocialMediaDashboard, getSocialMediaInsights, placeSocialMediaOrder, saveSocialMediaSetup, uploadSocialProfilePhoto } from "../controllers/socialMedia.controller.js";
import { cancelSocialMediaSubscription } from "../controllers/payment.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import { receiveProfilePhotoUpload } from "../middlewares/logoUpload.middleware.js";
import { availabilityCheckLimiter, uploadLimiter } from "../middlewares/rateLimit.middleware.js";

const router = Router();
router.use(authenticate);
router.get("/dashboard", getSocialMediaDashboard);
router.get("/slug-availability", availabilityCheckLimiter, checkSocialSlugAvailability);
router.put("/setup", saveSocialMediaSetup);
router.post("/photo", uploadLimiter, receiveProfilePhotoUpload, uploadSocialProfilePhoto);
router.post("/order", placeSocialMediaOrder);
router.get("/insights", getSocialMediaInsights);
router.get("/plan", (req, res, next) => { req.params.productSlug = "social-media-card"; return getProductPlanHistory(req, res, next); });
router.post("/plan/cancel", cancelSocialMediaSubscription);
export default router;
