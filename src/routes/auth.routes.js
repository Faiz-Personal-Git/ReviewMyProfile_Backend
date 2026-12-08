
import { Router } from "express";
import rateLimit from "express-rate-limit";

import {
    signIn,
    signOut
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

router.post("/signin", signInLimiter, signIn);
router.post("/signout", authenticate, signOut);

export default router;
