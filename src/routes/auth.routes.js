
import { Router } from "express";
import rateLimit from "express-rate-limit";

import {
    signIn,
    requestSignInOtp,
    verifySignInOtp,
    signOut,
    requestPasswordReset,
    validatePasswordResetToken,
    resetPassword
} from "../controllers/auth.controller.js";

import { authenticate } from "../middlewares/auth.middleware.js";

const router = Router();

const signInLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many sign-in attempts. Please wait 15 minutes and try again."
    }
});

const passwordResetRequestLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: "draft-8", legacyHeaders: false, message: { success: false, message: "Too many reset requests. Try again in an hour." } });
const passwordResetActionLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: "draft-8", legacyHeaders: false, message: { success: false, message: "Too many attempts. Please wait and try again." } });
const signInOtpRequestLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: "draft-8", legacyHeaders: false, message: { success: false, message: "Too many code requests. Please wait an hour and try again." } });
const signInOtpVerifyLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: "draft-8", legacyHeaders: false, message: { success: false, message: "Too many code attempts. Please wait and try again." } });

router.post("/signin", signInLimiter, signIn);
router.post("/signin/otp/request", signInOtpRequestLimiter, requestSignInOtp);
router.post("/signin/otp/verify", signInOtpVerifyLimiter, verifySignInOtp);
router.post("/forgot-password", passwordResetRequestLimiter, requestPasswordReset);
router.post("/reset-password/validate", passwordResetActionLimiter, validatePasswordResetToken);
router.post("/reset-password", passwordResetActionLimiter, resetPassword);
router.post("/signout", authenticate, signOut);

export default router;
