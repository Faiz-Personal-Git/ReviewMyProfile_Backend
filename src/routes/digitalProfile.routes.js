import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware.js";
import { checkBusinessCompanySlugAvailability, checkDigitalProfileSlugAvailability, createBusinessTeamMember, getBusinessTeam, getDigitalProfileDashboard, getDigitalProfileInsights, saveDigitalProfile, setBusinessTeamMemberStatus, uploadBusinessDocument, uploadDigitalProfileMedia, uploadProfessionalResume } from "../controllers/digitalProfile.controller.js";
import { receiveBusinessDocumentUpload, receiveResumeUpload, receiveSafetyTagPhotoUpload } from "../middlewares/logoUpload.middleware.js";

const router = Router();
router.use(authenticate);
router.get("/:productSlug/dashboard", getDigitalProfileDashboard);
router.get("/:productSlug/slug-availability", checkDigitalProfileSlugAvailability);
router.get("/:productSlug/company-slug-availability", checkBusinessCompanySlugAvailability);
router.get("/:productSlug/insights", getDigitalProfileInsights);
router.put("/:productSlug/profile", saveDigitalProfile);
router.post("/:productSlug/media", receiveSafetyTagPhotoUpload, uploadDigitalProfileMedia);
router.post("/:productSlug/resume", receiveResumeUpload, uploadProfessionalResume);
router.post("/:productSlug/documents", receiveBusinessDocumentUpload, uploadBusinessDocument);
router.get("/business/team", getBusinessTeam);
router.post("/business/team", createBusinessTeamMember);
router.patch("/business/team/:memberId/status", setBusinessTeamMemberStatus);
export default router;
