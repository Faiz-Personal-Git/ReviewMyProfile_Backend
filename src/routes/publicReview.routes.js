import { Router } from "express";
import { profileLeadLimiter, publicEventLimiter, publicFeedbackLimiter, publicReadLimiter } from "../middlewares/rateLimit.middleware.js";
import { getPublicReviewForm, submitPublicFeedback } from "../controllers/publicReview.controller.js";
import { getPublicSocialProfile, trackSocialProfileClick } from "../controllers/socialMedia.controller.js";
import { getPublicSafetyTag } from "../controllers/safetyTag.controller.js";
import { captureDigitalProfileLead, getPublicDigitalProfile, trackPublicDigitalProfileEvent } from "../controllers/digitalProfile.controller.js";

const router = Router();
router.get("/google-review/:publicCode", publicReadLimiter, getPublicReviewForm);
router.post("/google-review/:publicCode/feedback", publicFeedbackLimiter, submitPublicFeedback);
router.get("/social-profile/:publicCode", publicReadLimiter, getPublicSocialProfile);
router.post("/social-profile/:publicCode/click", publicEventLimiter, trackSocialProfileClick);
router.get("/safety-tag/:publicCode", publicReadLimiter, getPublicSafetyTag);
router.get("/digital-profile/:slug", publicReadLimiter, getPublicDigitalProfile);
router.get("/digital-profile/business/:businessSlug/:slug", publicReadLimiter, getPublicDigitalProfile);
router.post("/digital-profile/:slug/event", publicEventLimiter, trackPublicDigitalProfileEvent);
router.post("/digital-profile/:slug/lead", profileLeadLimiter, captureDigitalProfileLead);
export default router;
