import rateLimit from "express-rate-limit";
import { configuration } from "../config/configuration.js";

function createLimiter({ windowMs, limit, message, skipSuccessfulRequests = false }) {
    return rateLimit({
        windowMs,
        limit,
        skipSuccessfulRequests,
        standardHeaders: "draft-8",
        legacyHeaders: false,
        message: {
            success: false,
            message
        }
    });
}

const configuredGlobalLimit = Number(process.env.API_RATE_LIMIT_MAX);
const globalLimit = Number.isInteger(configuredGlobalLimit) && configuredGlobalLimit > 0
    ? configuredGlobalLimit
    : configuration.node_env === "production" ? 300 : 1500;

export const globalLimiter = createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: globalLimit,
    message: "Too many requests. Please try again later."
});

// Auth & Account Security
export const signInLimiter = createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    message: "Too many sign-in attempts. Please wait 15 minutes and try again."
});

export const signUpLimiter = createLimiter({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    message: "Too many account creation attempts. Please try again in an hour."
});

export const signInOtpRequestLimiter = createLimiter({
    windowMs: 60 * 60 * 1000,
    limit: 5,
    message: "Too many code requests. Please wait an hour and try again."
});

export const signInOtpVerifyLimiter = createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    message: "Too many code attempts. Please wait and try again."
});

export const twoFactorVerifyLimiter = createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    message: "Too many authenticator attempts. Please wait and try again.",
});

export const passwordResetRequestLimiter = createLimiter({
    windowMs: 60 * 60 * 1000,
    limit: 5,
    message: "Too many reset requests. Try again in an hour."
});

export const passwordResetActionLimiter = createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    message: "Too many attempts. Please wait and try again."
});

export const passwordChangeLimiter = createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 8,
    message: "Too many password change attempts. Please wait and try again."
});

export const refreshLimiter = createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 60,
    message: "Too many session refresh requests. Please try again later."
});

export const signOutLimiter = createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    message: "Too many sign-out requests. Please try again later."
});

// Public Forms & Anti-Bot
export const contactLimiter = createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 8,
    message: "Too many contact requests. Please try again later."
});

export const newsletterSubscribeLimiter = createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 8,
    message: "Too many subscription attempts. Please try again later."
});

export const newsletterUnsubscribeLimiter = createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    message: "Too many unsubscribe attempts. Please try again later."
});

export const profileLeadLimiter = createLimiter({
    windowMs: 10 * 60 * 1000,
    limit: 20,
    message: "Too many enquiries from this network. Please try again later."
});

export const publicFeedbackLimiter = createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 15,
    message: "Too many feedback submissions. Please try again later."
});

export const publicEventLimiter = createLimiter({
    windowMs: 10 * 60 * 1000,
    limit: 120,
    message: "Too many tracking requests. Please slow down."
});

export const publicReadLimiter = createLimiter({
    windowMs: 10 * 60 * 1000,
    limit: 120,
    message: "Too many requests from this network. Please try again shortly."
});

// Commerce, Coupons & Payments
export const purchaseIntentLimiter = createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 25,
    message: "Too many checkout requests. Please try again later."
});

export const couponLimiter = createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 15,
    message: "Too many coupon attempts. Please wait and try again."
});

export const paymentLimiter = createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    message: "Too many payment requests. Please try again shortly."
});

export const webhookLimiter = createLimiter({
    windowMs: 60 * 1000,
    limit: 120,
    message: "Too many webhook requests."
});

// File Uploads & CPU-heavy Endpoints
export const uploadLimiter = createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    message: "Too many file uploads. Please wait a few minutes and try again."
});

// Sensitive Admin Operations
export const adminSensitiveLimiter = createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 40,
    message: "Too many sensitive admin requests. Please slow down."
});

// Slug availability checks (prevents rapid enumeration)
export const availabilityCheckLimiter = createLimiter({
    windowMs: 10 * 60 * 1000,
    limit: 60,
    message: "Too many availability checks. Please slow down."
});
