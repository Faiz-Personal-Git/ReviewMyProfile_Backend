import { Router } from "express";
import { checkSafetyTagSlugAvailability, getSafetyTagDashboard, getSafetyTagInsights, placeSafetyTagOrder, saveSafetyTagSetup, uploadSafetyTagCoverPhoto, uploadSafetyTagPhoto } from "../controllers/safetyTag.controller.js";
import { receiveSafetyTagPhotoUpload } from "../middlewares/logoUpload.middleware.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import { availabilityCheckLimiter, uploadLimiter } from "../middlewares/rateLimit.middleware.js";

const router = Router();
router.use(authenticate);
router.get("/:tagType/dashboard", getSafetyTagDashboard);
router.get("/:tagType/slug-availability", availabilityCheckLimiter, checkSafetyTagSlugAvailability);
router.get("/:tagType/insights", getSafetyTagInsights);
router.put("/:tagType/profile", saveSafetyTagSetup);
router.post("/:tagType/photo", uploadLimiter, receiveSafetyTagPhotoUpload, uploadSafetyTagPhoto);
router.post("/:tagType/cover", uploadLimiter, receiveSafetyTagPhotoUpload, uploadSafetyTagCoverPhoto);
router.post("/:tagType/order", placeSafetyTagOrder);
export default router;
