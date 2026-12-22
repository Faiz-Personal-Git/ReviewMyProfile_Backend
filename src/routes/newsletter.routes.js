import { Router } from "express";
import { adminSensitiveLimiter, newsletterSubscribeLimiter, newsletterUnsubscribeLimiter } from "../middlewares/rateLimit.middleware.js";
import { listNewsletterSubscribers, sendNewsletter, subscribeToNewsletter, unsubscribeFromNewsletter } from "../controllers/newsletter.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import { authorizeSuperAdmin } from "../middlewares/role.middleware.js";

const router = Router();

router.post("/subscribe", newsletterSubscribeLimiter, subscribeToNewsletter);
router.get("/unsubscribe/:token", newsletterUnsubscribeLimiter, unsubscribeFromNewsletter);
router.post("/unsubscribe/:token", newsletterUnsubscribeLimiter, unsubscribeFromNewsletter);
router.get("/subscribers", authenticate, authorizeSuperAdmin, listNewsletterSubscribers);
router.post("/send", authenticate, authorizeSuperAdmin, adminSensitiveLimiter, sendNewsletter);

export default router;
