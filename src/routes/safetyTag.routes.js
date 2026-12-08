import { Router } from "express";
import { checkSafetyTagSlugAvailability, getSafetyTagDashboard, getSafetyTagInsights, placeSafetyTagOrder, saveSafetyTagSetup, uploadSafetyTagPhoto } from "../controllers/safetyTag.controller.js";
import { receiveSafetyTagPhotoUpload } from "../middlewares/logoUpload.middleware.js";
import { authenticate } from "../middlewares/auth.middleware.js";

const router = Router();
router.use(authenticate);
router.get("/:tagType/dashboard", getSafetyTagDashboard);
router.get("/:tagType/slug-availability", checkSafetyTagSlugAvailability);
router.get("/:tagType/insights", getSafetyTagInsights);
router.put("/:tagType/profile", saveSafetyTagSetup);
router.post("/:tagType/photo", receiveSafetyTagPhotoUpload, uploadSafetyTagPhoto);
router.post("/:tagType/order", placeSafetyTagOrder);
export default router;
