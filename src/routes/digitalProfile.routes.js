import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware.js";
import { createBusinessTeamMember, getBusinessTeam, getDigitalProfileDashboard, getDigitalProfileInsights, saveDigitalProfile, setBusinessTeamMemberStatus } from "../controllers/digitalProfile.controller.js";
import { receiveSafetyTagPhotoUpload } from "../middlewares/logoUpload.middleware.js";
import { uploadDigitalProfileMedia } from "../controllers/digitalProfile.controller.js";

const router = Router();
router.use(authenticate);
router.get("/:productSlug/dashboard", getDigitalProfileDashboard);
router.get("/:productSlug/insights", getDigitalProfileInsights);
router.put("/:productSlug/profile", saveDigitalProfile);
router.post("/:productSlug/media", receiveSafetyTagPhotoUpload, uploadDigitalProfileMedia);
router.get("/business/team", getBusinessTeam);
router.post("/business/team", createBusinessTeamMember);
router.patch("/business/team/:memberId/status", setBusinessTeamMemberStatus);
export default router;
