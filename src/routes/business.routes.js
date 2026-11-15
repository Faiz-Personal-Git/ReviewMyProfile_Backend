import { Router } from "express";
import {
    createBusiness,
    deleteBusiness,
    getBusinesses,
    getBusinessById,
    updateBusiness
} from "../controllers/business.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";

const router = Router();

router.use(authenticate);
router.route("/").post(createBusiness).get(getBusinesses);
router.route("/:id").get(getBusinessById).put(updateBusiness).delete(deleteBusiness);

export default router;
