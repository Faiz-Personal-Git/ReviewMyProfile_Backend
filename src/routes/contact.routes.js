import { Router } from "express";
import rateLimit from "express-rate-limit";
import { submitContactLead } from "../controllers/contact.controller.js";

const router = Router();
const contactLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: "draft-8", legacyHeaders: false, message: { success: false, message: "Too many contact requests. Please try again later." } });

router.post("/submit", contactLimiter, submitContactLead);
export default router;
