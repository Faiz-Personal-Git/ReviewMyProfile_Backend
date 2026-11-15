import { Router } from "express";
import { getSafetyTagDashboard, getSafetyTagInsights, placeSafetyTagOrder, saveSafetyTagSetup, uploadSafetyTagPhoto } from "../controllers/safetyTag.controller.js";
import { receiveSafetyTagPhotoUpload } from "../middlewares/logoUpload.middleware.js";
import { authenticate } from "../middlewares/auth.middleware.js";

const router = Router();
router.use(authenticate);
router.get("/:tagType/dashboard", getSafetyTagDashboard);
router.get("/:tagType/insights", getSafetyTagInsights);
router.put("/:tagType/profile", saveSafetyTagSetup);
router.post("/:tagType/photo", receiveSafetyTagPhotoUpload, uploadSafetyTagPhoto);
router.post("/:tagType/order", placeSafetyTagOrder);
export default router;
