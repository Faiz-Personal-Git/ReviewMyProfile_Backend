import { Router } from "express";
import rateLimit from "express-rate-limit";
import { listNewsletterSubscribers, sendNewsletter, subscribeToNewsletter, unsubscribeFromNewsletter } from "../controllers/newsletter.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import { authorizeSuperAdmin } from "../middlewares/role.middleware.js";

const router = Router();
const subscribeLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: "draft-8", legacyHeaders: false, message: { success: false, message: "Too many subscription attempts. Please try again later." } });

router.post("/subscribe", subscribeLimiter, subscribeToNewsletter);
router.get("/unsubscribe/:token", unsubscribeFromNewsletter);
router.post("/unsubscribe/:token", unsubscribeFromNewsletter);
router.get("/subscribers", authenticate, authorizeSuperAdmin, listNewsletterSubscribers);
router.post("/send", authenticate, authorizeSuperAdmin, sendNewsletter);

export default router;
