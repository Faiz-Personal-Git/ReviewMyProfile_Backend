import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware.js";
import { paymentLimiter, webhookLimiter } from "../middlewares/rateLimit.middleware.js";
import { cancelProductSubscription, createPurchaseCheckout, createSubscriptionCheckout, handleRazorpayWebhook, verifyPurchaseCheckout, verifySubscriptionCheckout } from "../controllers/payment.controller.js";
import { getProductPlanHistory } from "../controllers/googleReviewAnalytics.controller.js";

const router = Router();
router.post("/razorpay/subscription", authenticate, paymentLimiter, createSubscriptionCheckout);
router.post("/razorpay/verify-subscription", authenticate, paymentLimiter, verifySubscriptionCheckout);
router.post("/razorpay/purchase-intent", authenticate, paymentLimiter, createPurchaseCheckout);
router.post("/razorpay/verify-purchase-intent", authenticate, paymentLimiter, verifyPurchaseCheckout);
router.post("/razorpay/subscriptions/:productSlug/cancel", authenticate, paymentLimiter, cancelProductSubscription);
router.get("/products/:productSlug/plan", authenticate, getProductPlanHistory);
router.post("/razorpay/webhook", webhookLimiter, handleRazorpayWebhook);
export default router;
