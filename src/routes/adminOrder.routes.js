import { Router } from "express";
import { getAdminOrders, updateAdminOrder } from "../controllers/adminOrder.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import { authorizeSuperAdmin } from "../middlewares/role.middleware.js";

const router = Router();
router.use(authenticate, authorizeSuperAdmin);
router.get("/", getAdminOrders);
router.patch("/:id", updateAdminOrder);
export default router;
