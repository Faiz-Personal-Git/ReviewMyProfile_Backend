
import app from "./src/app.js";
import connectDB from "./src/config/database.js";
import { configuration } from "./src/config/configuration.js";
import { startSubscriptionExpiryJob } from "./src/services/subscriptionExpiry.job.js";
import { syncPhysicalCatalog } from "./src/services/physicalCatalog.service.js";
import { assertContactDataEncryptionConfigured } from "./src/utils/contactDataEncryption.js";



const PORT = configuration.port || 5000;

const startServer = async () => {
    try {
        assertContactDataEncryptionConfigured();
        await connectDB();
        await syncPhysicalCatalog();
        const stopSubscriptionExpiryJob = startSubscriptionExpiryJob();

        const server = app.listen(PORT, () => {
            console.log(`
                ========================================
                Server Started Successfully
                Environment: ${configuration.node_env}
                Port: ${PORT}
                URL: http://localhost:${PORT}
                ========================================
            `);
        });

        // Graceful shutdown
        const shutdown = (signal) => {
            console.log(`${signal} received. Shutting down...`);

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
