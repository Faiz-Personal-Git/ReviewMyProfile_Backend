import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware.js";
import {
    disconnectInstagram,
    getInstagramStatus,
    handleInstagramCallback,
    startInstagramOAuth,
    syncInstagramStats,
} from "../controllers/instagramIntegration.controller.js";

const router = Router();

router.get("/callback", handleInstagramCallback);
router.get("/status", authenticate, getInstagramStatus);
router.get("/connect", authenticate, startInstagramOAuth);
router.post("/sync", authenticate, syncInstagramStats);
router.delete("/disconnect", authenticate, disconnectInstagram);

export default router;
