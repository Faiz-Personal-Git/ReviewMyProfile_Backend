import "dotenv/config";
import mongoose from "mongoose";
import connectDB from "../config/database.js";
import User from "../models/user.model.js";
import { encryptRoleForUser, isEncryptedRole } from "../utils/roleEncryption.js";

async function migrateUserRoles() {
    await connectDB();
    const docs = await User.collection
        .find({}, { projection: { _id: 1, role: 1 } })
        .toArray();

    let encrypted = 0;
    let alreadyEncrypted = 0;

    for (const doc of docs) {
        if (isEncryptedRole(doc.role)) {
            alreadyEncrypted += 1;
            continue;
        }
        const nextRole = encryptRoleForUser(doc.role || "user", doc._id);
        await User.collection.updateOne(
            { _id: doc._id },
            { $set: { role: nextRole } }
        );
        encrypted += 1;
    }

    console.log(
        `Role encryption complete. Total: ${docs.length}, Encrypted now: ${encrypted}, Already encrypted: ${alreadyEncrypted}`
    );
    await mongoose.connection.close();
}

migrateUserRoles().catch(async (error) => {
    console.error("Role encryption migration failed:", error);
    await mongoose.connection.close().catch(() => {});
    process.exit(1);
});
