import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware.js";
import { availabilityCheckLimiter, uploadLimiter } from "../middlewares/rateLimit.middleware.js";
import { bulkImportBusinessTeam, checkBusinessCompanySlugAvailability, checkDigitalProfileSlugAvailability, createBusinessTeamMember, createScannedDigitalProfileLead, deleteBusinessTeamMember, getBusinessTeam, getBusinessTeamAnalytics, getDigitalProfileDashboard, getDigitalProfileInsights, getDigitalProfileLeads, saveDigitalProfile, setBusinessTeamMemberStatus, updateBusinessTeamMember, updateBusinessTeamSettings, uploadBusinessDocument, uploadDigitalProfileMedia, uploadProfessionalResume } from "../controllers/digitalProfile.controller.js";
import { deleteProfileBooking, listProfileBookings, updateProfileBookingStatus } from "../controllers/profileBooking.controller.js";
import { generateAiBio } from "../controllers/aiBio.controller.js";
import { scanBusinessCardWithGemini } from "../controllers/cardScan.controller.js";
import {
    createBusinessEvent,
    deleteBusinessCentralLead,
    deleteBusinessEvent,
    getBusinessCentralLeads,
    listBusinessEvents,
    updateBusinessCentralLead,
    updateBusinessEvent,
} from "../controllers/businessB2b.controller.js";
import { receiveBusinessDocumentUpload, receiveResumeUpload, receiveSafetyTagPhotoUpload } from "../middlewares/logoUpload.middleware.js";

const router = Router();
router.use(authenticate);
router.post("/ai-bio", generateAiBio);
router.post("/scan-card", scanBusinessCardWithGemini);
router.get("/:productSlug/dashboard", getDigitalProfileDashboard);
router.get("/:productSlug/slug-availability", availabilityCheckLimiter, checkDigitalProfileSlugAvailability);
router.get("/:productSlug/company-slug-availability", availabilityCheckLimiter, checkBusinessCompanySlugAvailability);
router.get("/:productSlug/insights", getDigitalProfileInsights);
router.get("/:productSlug/leads", getDigitalProfileLeads);
router.post("/:productSlug/leads", createScannedDigitalProfileLead);
router.get("/:productSlug/bookings", listProfileBookings);
router.patch("/:productSlug/bookings/:bookingId", updateProfileBookingStatus);
router.delete("/:productSlug/bookings/:bookingId", deleteProfileBooking);
router.put("/:productSlug/profile", saveDigitalProfile);
router.post("/:productSlug/media", uploadLimiter, receiveSafetyTagPhotoUpload, uploadDigitalProfileMedia);
router.post("/:productSlug/resume", uploadLimiter, receiveResumeUpload, uploadProfessionalResume);
router.post("/:productSlug/documents", uploadLimiter, receiveBusinessDocumentUpload, uploadBusinessDocument);
router.get("/business/team", getBusinessTeam);
router.get("/business/team/analytics", getBusinessTeamAnalytics);
router.post("/business/team", createBusinessTeamMember);
router.post("/business/team/bulk-import", bulkImportBusinessTeam);
router.patch("/business/team/settings", updateBusinessTeamSettings);
router.patch("/business/team/:memberId", updateBusinessTeamMember);
router.patch("/business/team/:memberId/status", setBusinessTeamMemberStatus);
router.delete("/business/team/:memberId", deleteBusinessTeamMember);
router.get("/business/central-leads", getBusinessCentralLeads);
router.patch("/business/central-leads/:leadId", updateBusinessCentralLead);
router.delete("/business/central-leads/:leadId", deleteBusinessCentralLead);
router.get("/business/events", listBusinessEvents);
router.post("/business/events", createBusinessEvent);
router.patch("/business/events/:eventId", updateBusinessEvent);
router.delete("/business/events/:eventId", deleteBusinessEvent);
export default router;
