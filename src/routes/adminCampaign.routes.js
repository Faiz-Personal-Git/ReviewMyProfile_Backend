import express from "express";
import { authenticate } from "../middlewares/auth.middleware.js";
import { authorizeSuperAdmin } from "../middlewares/role.middleware.js";
import {
  listCampaigns,
  createCampaign,
  updateCampaign,
  deleteCampaign,
} from "../controllers/promotion.controller.js";

const router = express.Router();

router.use(authenticate, authorizeSuperAdmin);

router.get("/", listCampaigns);
router.post("/", createCampaign);
router.patch("/:id", updateCampaign);
router.delete("/:id", deleteCampaign);

export default router;
