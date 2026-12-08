import { Router } from "express";
import { getPublicReviewForm, submitPublicFeedback } from "../controllers/publicReview.controller.js";
import { getPublicSocialProfile, trackSocialProfileClick } from "../controllers/socialMedia.controller.js";
import { getPublicSafetyTag } from "../controllers/safetyTag.controller.js";
import { captureDigitalProfileLead, getPublicDigitalProfile, trackPublicDigitalProfileEvent } from "../controllers/digitalProfile.controller.js";

const router = Router();
router.get("/google-review/:publicCode", getPublicReviewForm);
router.post("/google-review/:publicCode/feedback", submitPublicFeedback);
router.get("/social-profile/:publicCode", getPublicSocialProfile);
router.post("/social-profile/:publicCode/click", trackSocialProfileClick);
router.get("/safety-tag/:publicCode", getPublicSafetyTag);
router.get("/digital-profile/:slug", getPublicDigitalProfile);
router.get("/digital-profile/business/:businessSlug/:slug", getPublicDigitalProfile);
router.post("/digital-profile/:slug/event", trackPublicDigitalProfileEvent);
router.post("/digital-profile/:slug/lead", captureDigitalProfileLead);
export default router;
