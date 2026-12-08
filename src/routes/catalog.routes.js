import { Router } from "express";
import { claimPurchaseIntent, createPurchaseIntent, getCatalog, getPurchaseIntent } from "../controllers/catalog.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";

const router = Router();
router.get("/", getCatalog);
router.post("/purchase-intents", createPurchaseIntent);
router.post("/purchase-intents/claim", authenticate, claimPurchaseIntent);
router.get("/purchase-intents/:token", authenticate, getPurchaseIntent);
export default router;
