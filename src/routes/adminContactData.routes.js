import { Router } from "express";
import { decryptAdminValue, encryptAdminValue } from "../controllers/adminContactData.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import { authorizeSuperAdmin } from "../middlewares/role.middleware.js";
import { adminSensitiveLimiter } from "../middlewares/rateLimit.middleware.js";

const router = Router();
router.use(authenticate, authorizeSuperAdmin, adminSensitiveLimiter);
router.post("/encrypt", encryptAdminValue);
router.post("/decrypt", decryptAdminValue);

export default router;
