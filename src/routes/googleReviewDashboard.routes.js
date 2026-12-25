import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware.js";
import { receiveLogoUpload } from "../middlewares/logoUpload.middleware.js";
import { availabilityCheckLimiter, uploadLimiter } from "../middlewares/rateLimit.middleware.js";
import { uploadBusinessLogo } from "../controllers/businessLogo.controller.js";
import { getGoogleReviewPlanHistory } from "../controllers/googleReviewAnalytics.controller.js";
import {
    createManualGoogleReviewFeedback,
    getGoogleReviewInsights,
    listGoogleReviewFeedback,
    updateGoogleReviewFeedback,
} from "../controllers/googleReviewInsights.controller.js";
import { generateOwnerReplySuggestion } from "../controllers/reviewAssistant.controller.js";
import { cancelGoogleReviewSubscription } from "../controllers/payment.controller.js";
import {
    getGoogleReviewDashboard,
    checkGoogleReviewSlugAvailability,
    placeGoogleReviewOrder,
    saveGoogleReviewSetup
} from "../controllers/googleReviewDashboard.controller.js";

const router = Router();
router.use(authenticate);
router.get("/dashboard", getGoogleReviewDashboard);
router.get("/slug-availability", availabilityCheckLimiter, checkGoogleReviewSlugAvailability);
router.put("/setup", saveGoogleReviewSetup);
router.post("/order", placeGoogleReviewOrder);
router.post("/logo", uploadLimiter, receiveLogoUpload, uploadBusinessLogo);
router.get("/insights", getGoogleReviewInsights);
router.get("/reviews", listGoogleReviewFeedback);
router.post("/reviews", createManualGoogleReviewFeedback);
router.post("/reviews/suggest-reply", generateOwnerReplySuggestion);
router.patch("/reviews/:id", updateGoogleReviewFeedback);
router.get("/plan", getGoogleReviewPlanHistory);
router.post("/plan/cancel", cancelGoogleReviewSubscription);
export default router;
