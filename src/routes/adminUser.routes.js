import { Router } from "express";
import {
    createCustomerSegment,
    deleteCustomerSegment,
    duplicateCustomerSegment,
    listAdminUsers,
    listCustomerSegments,
    resetAdminUserPassword,
    resetAdminUserTwoFactor,
    updateAdminUser,
    updateCustomerSegment,
} from "../controllers/adminUser.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import { authorizeSuperAdmin } from "../middlewares/role.middleware.js";

const router = Router();
router.use(authenticate, authorizeSuperAdmin);

// Customer segments (must be mounted before /:id)
router.get("/segments", listCustomerSegments);
router.post("/segments", createCustomerSegment);
router.patch("/segments/:segmentId", updateCustomerSegment);
router.post("/segments/:segmentId/duplicate", duplicateCustomerSegment);
router.delete("/segments/:segmentId", deleteCustomerSegment);

// Users
router.get("/", listAdminUsers);
router.patch("/:id", updateAdminUser);
router.post("/:id/password", resetAdminUserPassword);
router.post("/:id/two-factor/reset", resetAdminUserTwoFactor);

export default router;
