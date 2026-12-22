import { Router } from "express";
import { contactLimiter } from "../middlewares/rateLimit.middleware.js";
import { submitContactLead } from "../controllers/contact.controller.js";

const router = Router();

router.post("/submit", contactLimiter, submitContactLead);
export default router;
