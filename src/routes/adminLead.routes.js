import { Router } from "express";
import { listAdminContactLeads } from "../controllers/contact.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import { authorizeSuperAdmin } from "../middlewares/role.middleware.js";

const router = Router();
router.use(authenticate, authorizeSuperAdmin);
router.get("/", listAdminContactLeads);
export default router;
