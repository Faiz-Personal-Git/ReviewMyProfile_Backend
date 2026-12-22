
import { Router } from "express";
import {
    signInLimiter,
    passwordResetRequestLimiter,
    passwordResetActionLimiter,
    signInOtpRequestLimiter,
    signInOtpVerifyLimiter,
    refreshLimiter,
    signOutLimiter
} from "../middlewares/rateLimit.middleware.js";

import {
    signIn,
    requestSignInOtp,
    verifySignInOtp,
    refreshSignInSession,
    signOut,
    requestPasswordReset,
    validatePasswordResetToken,
    resetPassword
} from "../controllers/auth.controller.js";

const router = Router();

router.post("/signin", signInLimiter, signIn);
router.post("/signin/otp/request", signInOtpRequestLimiter, requestSignInOtp);
router.post("/signin/otp/verify", signInOtpVerifyLimiter, verifySignInOtp);
router.post("/refresh", refreshLimiter, refreshSignInSession);
router.post("/forgot-password", passwordResetRequestLimiter, requestPasswordReset);
router.post("/reset-password/validate", passwordResetActionLimiter, validatePasswordResetToken);
router.post("/reset-password", passwordResetActionLimiter, resetPassword);
router.post("/signout", signOutLimiter, signOut);

export default router;
