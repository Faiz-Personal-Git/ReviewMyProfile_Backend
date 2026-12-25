import express from "express";
import { authenticate } from "../middlewares/auth.middleware.js";
import { authorizeSuperAdmin } from "../middlewares/role.middleware.js";
import {
  listPromotions,
  createPromotion,
  updatePromotion,
  deletePromotion,
} from "../controllers/promotion.controller.js";

const router = express.Router();

router.use(authenticate, authorizeSuperAdmin);

router.get("/", listPromotions);
router.post("/", createPromotion);
router.patch("/:id", updatePromotion);
router.delete("/:id", deletePromotion);

export default router;
