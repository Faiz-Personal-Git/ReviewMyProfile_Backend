import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware.js";
import { cancelProductSubscription, createSubscriptionCheckout, handleRazorpayWebhook, verifySubscriptionCheckout } from "../controllers/payment.controller.js";
import { getProductPlanHistory } from "../controllers/googleReviewAnalytics.controller.js";

const router = Router();
router.post("/razorpay/subscription", authenticate, createSubscriptionCheckout);
router.post("/razorpay/verify-subscription", authenticate, verifySubscriptionCheckout);
router.post("/razorpay/subscriptions/:productSlug/cancel", authenticate, cancelProductSubscription);
router.get("/products/:productSlug/plan", authenticate, getProductPlanHistory);
router.post("/razorpay/webhook", handleRazorpayWebhook);
export default router;
