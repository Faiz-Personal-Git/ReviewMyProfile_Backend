
import http from "node:http";
import app from "./src/app.js";
import connectDB from "./src/config/database.js";
import { configuration } from "./src/config/configuration.js";
import { startSubscriptionExpiryJob } from "./src/services/subscriptionExpiry.job.js";
import { syncPackageCatalog } from "./src/services/packageCatalog.service.js";
import { assertContactDataEncryptionConfigured } from "./src/utils/contactDataEncryption.js";
import { initChatSocket } from "./src/services/chatSocket.service.js";



const PORT = configuration.port || 5000;

const assertRuntimeSecurityConfig = () => {
    if (!configuration.jwtSecret || configuration.jwtSecret.length < 32) {
        throw new Error("JWT_SECRET must be set and at least 32 characters long.");
    }
    if (configuration.node_env === "production") {
        if (!configuration.cookieSecret || configuration.cookieSecret.length < 32) {
            throw new Error("COOKIE_SECRET must be set and at least 32 characters long in production.");
        }
        if (!process.env.TURNSTILE_SECRET_KEY?.trim()) {
            console.warn("WARNING: TURNSTILE_SECRET_KEY is not set. Human verification on public forms will return 503.");
        }
    }
};

const startServer = async () => {
    try {
        assertRuntimeSecurityConfig();
        assertContactDataEncryptionConfigured();
        await connectDB();
        await syncPackageCatalog();
        const stopSubscriptionExpiryJob = startSubscriptionExpiryJob();

        const httpServer = http.createServer(app);
        const io = initChatSocket(httpServer);

        const server = httpServer.listen(PORT, () => {
            console.log(`
                ========================================
                Server Started Successfully
                Environment: ${configuration.node_env}
                Port: ${PORT}
                URL: http://localhost:${PORT}
                Socket.IO: Enabled
                ========================================
            `);
        });

        // Graceful shutdown
        const shutdown = (signal) => {
            console.log(`${signal} received. Shutting down...`);
            io.close();
            server.close(async () => {
                const mongoose = await import("mongoose");
                stopSubscriptionExpiryJob();
                await mongoose.default.connection.close();
                process.exit(0);
            });
        };

        process.on("SIGTERM", () => shutdown("SIGTERM"));
        process.on("SIGINT", () => shutdown("SIGINT"));

    } catch (error) {
        console.error("Server Startup Failed:", error);
        process.exit(1);
    }
};

startServer();
