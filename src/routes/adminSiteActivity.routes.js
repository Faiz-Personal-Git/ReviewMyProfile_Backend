import express from "express";
import { authenticate } from "../middlewares/auth.middleware.js";
import { authorizeSuperAdmin } from "../middlewares/role.middleware.js";
import {
  getSiteActivityOverview,
  getUserSiteActivity,
  getSessionReplay,
} from "../controllers/siteActivity.controller.js";

const router = express.Router();

router.use(authenticate, authorizeSuperAdmin);

router.get("/overview", getSiteActivityOverview);
router.get("/users/:userId", getUserSiteActivity);
router.get("/sessions/:sessionId", getSessionReplay);

export default router;
