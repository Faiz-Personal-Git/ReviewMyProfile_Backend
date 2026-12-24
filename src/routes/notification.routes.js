import express from "express";
import { authenticate } from "../middlewares/auth.middleware.js";
import {
    listNotifications,
    markAllNotificationsRead,
    setNotificationReadState
} from "../controllers/notification.controller.js";

const router = express.Router();

router.use(authenticate);

router.get("/", listNotifications);
router.post("/read-all", markAllNotificationsRead);
router.patch("/:id/read", setNotificationReadState);

export default router;
