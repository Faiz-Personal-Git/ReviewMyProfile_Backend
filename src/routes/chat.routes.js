import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware.js";
import { authorizeSuperAdmin } from "../middlewares/role.middleware.js";
import { receiveChatAttachments } from "../middlewares/chatAttachmentUpload.middleware.js";
import {
    deleteConversation,
    deleteMessage,
    getUnreadCount,
    listConversations,
    listMessages,
    markReadRest,
    sendAttachmentsRest,
    sendMessageRest,
    startConversation,
    updateConversationMeta,
} from "../controllers/chat.controller.js";

const router = Router();

router.use(authenticate);

router.get("/unread-count", getUnreadCount);
router.get("/conversations", listConversations);
router.post("/conversations/start", startConversation);
router.get("/conversations/:id/messages", listMessages);
router.post("/conversations/:id/messages", sendMessageRest);
router.post(
    "/conversations/:id/attachments",
    authorizeSuperAdmin,
    receiveChatAttachments,
    sendAttachmentsRest
);
router.patch("/conversations/:id/read", markReadRest);
router.patch("/conversations/:id/meta", updateConversationMeta);
router.delete("/conversations/:id/messages/:messageId", deleteMessage);
router.delete("/conversations/:id", deleteConversation);

export default router;
