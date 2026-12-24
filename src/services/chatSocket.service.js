import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { configuration } from "../config/configuration.js";
import User from "../models/user.model.js";
import ChatConversation from "../models/chatConversation.model.js";
import {
    canAccessConversation,
    createMessageInternal,
    isAdminRole,
    markConversationReadInternal,
} from "../controllers/chat.controller.js";

let ioInstance = null;
const onlineUserSockets = new Map(); // userId -> count
const onlineAdminIds = new Set();

export function getIO() {
    return ioInstance;
}

export function isUserOnline(userId) {
    return (onlineUserSockets.get(String(userId)) || 0) > 0;
}

export function hasOnlineAdmin() {
    return onlineAdminIds.size > 0;
}

export function emitToConversation(conv, event, payload) {
    if (!ioInstance || !conv) return;
    if (conv.type === "support") {
        ioInstance.to("role:superadmin").emit(event, payload);
        if (conv.customerUserId) {
            ioInstance.to(`user:${conv.customerUserId}`).emit(event, payload);
        }
    } else {
        for (const pid of conv.participants || []) {
            ioInstance.to(`user:${pid}`).emit(event, payload);
        }
    }
}

export function initChatSocket(httpServer) {
    const allowedOrigins = String(configuration.clientUrl || "")
        .split(",")
        .map((v) => {
            try {
                return new URL(v.trim()).origin;
            } catch {
                return "";
            }
        })
        .filter(Boolean);

    const io = new Server(httpServer, {
        cors: {
            origin: allowedOrigins.length ? allowedOrigins : true,
            credentials: true,
            methods: ["GET", "POST"],
        },
        pingTimeout: 25000,
        pingInterval: 20000,
        maxHttpBufferSize: 64 * 1024, // text-only safety limit
    });

    io.use(async (socket, next) => {
        try {
            const rawToken =
                socket.handshake.auth?.token ||
                String(socket.handshake.headers?.authorization || "").replace(/^Bearer\s+/i, "");
            if (!rawToken || rawToken.length > 2048) {
                return next(new Error("Authentication required"));
            }
            const decoded = jwt.verify(rawToken, configuration.jwtSecret, { algorithms: ["HS256"] });
            if (!decoded?.sub || !mongoose.isValidObjectId(decoded.sub)) {
                return next(new Error("Invalid token"));
            }
            const user = await User.findById(decoded.sub).select(
                "_id name role accountType parentBusinessOwnerId isActive"
            );
            if (!user || !user.isActive) {
                return next(new Error("User inactive or not found"));
            }
            socket.data.user = {
                id: String(user._id),
                name: user.name || "User",
                role: user.role || "user",
                accountType: user.accountType || "standard",
                parentBusinessOwnerId: user.parentBusinessOwnerId
                    ? String(user.parentBusinessOwnerId)
                    : null,
            };
            return next();
        } catch {
            return next(new Error("Invalid or expired token"));
        }
    });

    io.on("connection", (socket) => {
        const user = socket.data.user;
        const uid = user.id;
        const userIsAdmin = isAdminRole(user.role);

        socket.join(`user:${uid}`);
        if (userIsAdmin) {
            socket.join("role:superadmin");
            onlineAdminIds.add(uid);
        }

        const prevCount = onlineUserSockets.get(uid) || 0;
        onlineUserSockets.set(uid, prevCount + 1);

        if (prevCount === 0) {
            if (userIsAdmin) {
                io.emit("chat:support-presence", { online: true });
            } else {
                io.to("role:superadmin").emit("chat:presence", { userId: uid, online: true });
                if (user.accountType === "business_owner") {
                    // Notify employees when owner comes online
                    User.find({ parentBusinessOwnerId: uid, accountType: "business_employee" })
                        .select("_id")
                        .lean()
                        .then((emps) => {
                            for (const e of emps) {
                                io.to(`user:${e._id}`).emit("chat:presence", { userId: uid, online: true });
                            }
                        })
                        .catch(() => {});
                } else if (user.parentBusinessOwnerId) {
                    io.to(`user:${user.parentBusinessOwnerId}`).emit("chat:presence", {
                        userId: uid,
                        online: true,
                    });
                }
            }
        }

        // Send message with acknowledgement callback
        const msgTimestamps = [];
        socket.on("chat:send", async (payload, ack) => {
            try {
                // Lightweight anti-spam: max 25 messages / 10 seconds per socket
                const now = Date.now();
                while (msgTimestamps.length && now - msgTimestamps[0] > 10000) msgTimestamps.shift();
                if (msgTimestamps.length >= 25) {
                    if (typeof ack === "function") {
                        ack({ ok: false, message: "Too many messages. Please wait a moment." });
                    }
                    return;
                }
                msgTimestamps.push(now);

                const result = await createMessageInternal({
                    userId: uid,
                    conversationId: payload?.conversationId,
                    rawText: payload?.text,
                    replyToId: payload?.replyToId,
                });
                if (typeof ack === "function") ack(result);
            } catch {
                if (typeof ack === "function") {
                    ack({ ok: false, message: "Could not send message." });
                }
            }
        });

        socket.on("chat:typing", async (payload) => {
            try {
                const conversationId = payload?.conversationId;
                if (!mongoose.isValidObjectId(conversationId)) return;
                const conv = await ChatConversation.findById(conversationId).select(
                    "type customerUserId participants"
                );
                if (!conv || !canAccessConversation(user, conv)) return;
                const isTyping = Boolean(payload?.isTyping);
                const eventPayload = {
                    conversationId: String(conv._id),
                    userId: uid,
                    name: userIsAdmin ? "Blinq Support" : user.name,
                    isTyping,
                };
                if (conv.type === "support") {
                    if (userIsAdmin) {
                        io.to(`user:${conv.customerUserId}`).emit("chat:typing", eventPayload);
                    } else {
                        io.to("role:superadmin").emit("chat:typing", eventPayload);
                    }
                } else {
                    for (const pid of conv.participants || []) {
                        if (String(pid) !== uid) {
                            io.to(`user:${pid}`).emit("chat:typing", eventPayload);
                        }
                    }
                }
            } catch {
                // Ignore transient typing errors
            }
        });

        socket.on("chat:read", async (payload) => {
            try {
                await markConversationReadInternal({
                    userId: uid,
                    conversationId: payload?.conversationId,
                });
            } catch {
                // Ignore transient read errors
            }
        });

        socket.on("disconnect", () => {
            const count = Math.max(0, (onlineUserSockets.get(uid) || 1) - 1);
            if (count === 0) {
                onlineUserSockets.delete(uid);
                if (userIsAdmin) {
                    onlineAdminIds.delete(uid);
                    if (!hasOnlineAdmin()) {
                        io.emit("chat:support-presence", { online: false });
                    }
                } else {
                    io.to("role:superadmin").emit("chat:presence", { userId: uid, online: false });
                    if (user.accountType === "business_owner") {
                        User.find({ parentBusinessOwnerId: uid, accountType: "business_employee" })
                            .select("_id")
                            .lean()
                            .then((emps) => {
                                for (const e of emps) {
                                    io.to(`user:${e._id}`).emit("chat:presence", { userId: uid, online: false });
                                }
                            })
                            .catch(() => {});
                    } else if (user.parentBusinessOwnerId) {
                        io.to(`user:${user.parentBusinessOwnerId}`).emit("chat:presence", {
                            userId: uid,
                            online: false,
                        });
                    }
                }
            } else {
                onlineUserSockets.set(uid, count);
            }
        });
    });

    ioInstance = io;
    return io;
}
