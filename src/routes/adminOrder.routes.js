import { Router } from "express";
import { getAdminOrders, updateAdminOrder } from "../controllers/adminOrder.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import { authorizeAdmin } from "../middlewares/role.middleware.js";

const router = Router();
router.use(authenticate, authorizeAdmin);
router.get("/", getAdminOrders);
router.patch("/:id", updateAdminOrder);
export default router;
