import { Router } from "express";
import { getAdminDashboard } from "../controllers/adminDashboard.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import { authorizeSuperAdmin } from "../middlewares/role.middleware.js";

const router = Router();
router.use(authenticate, authorizeSuperAdmin);
router.get("/", getAdminDashboard);
export default router;
