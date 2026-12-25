import express from "express";
import { trackActivityBatch } from "../controllers/siteActivity.controller.js";

const router = express.Router();

// Accept sendBeacon text/plain bodies as well as standard JSON
router.post(
  "/track",
  express.text({ type: "text/plain", limit: "64kb" }),
  (req, res, next) => {
    if (typeof req.body === "string") {
      try {
        req.body = JSON.parse(req.body);
      } catch {
        req.body = {};
      }
    }
    next();
  },
  trackActivityBatch
);

export default router;
