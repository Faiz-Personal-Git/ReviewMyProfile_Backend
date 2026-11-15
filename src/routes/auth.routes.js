
import { Router } from "express";

import {
    signIn,
    signOut
} from "../controllers/auth.controller.js";

import { authenticate } from "../middlewares/auth.middleware.js";

const router = Router();

router.post("/signin", signIn);
router.post("/signout", authenticate, signOut);

export default router;