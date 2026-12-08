import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware.js";
import { cancelProductSubscription, createPurchaseCheckout, createSubscriptionCheckout, handleRazorpayWebhook, verifyPurchaseCheckout, verifySubscriptionCheckout } from "../controllers/payment.controller.js";
import { getProductPlanHistory } from "../controllers/googleReviewAnalytics.controller.js";

const router = Router();
router.post("/razorpay/subscription", authenticate, createSubscriptionCheckout);
router.post("/razorpay/verify-subscription", authenticate, verifySubscriptionCheckout);
router.post("/razorpay/purchase-intent", authenticate, createPurchaseCheckout);
router.post("/razorpay/verify-purchase-intent", authenticate, verifyPurchaseCheckout);
router.post("/razorpay/subscriptions/:productSlug/cancel", authenticate, cancelProductSubscription);
router.get("/products/:productSlug/plan", authenticate, getProductPlanHistory);
router.post("/razorpay/webhook", handleRazorpayWebhook);
export default router;
