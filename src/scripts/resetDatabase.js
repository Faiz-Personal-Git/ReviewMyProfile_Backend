import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import connectDB from "../config/database.js";
import User from "../models/user.model.js";
import { decryptRoleForUser } from "../utils/roleEncryption.js";

const KEEP_COLLECTIONS = new Set([
    "packages",
    "plans",
    "products",
    "blogcategories",
    "users", // handled partially: keep only superadmin
]);

// Keep product images so the preserved `products` catalog doesn't break.
const KEEP_UPLOAD_DIRS = new Set(["products"]);

const uploadsRoot = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../uploads"
);

function removeFilesInDir(dirPath) {
    let removed = 0;
    if (!fs.existsSync(dirPath)) return removed;
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
        const full = path.join(dirPath, entry.name);
        if (entry.isDirectory()) {
            removed += removeFilesInDir(full);
            if (fs.readdirSync(full).length === 0) fs.rmdirSync(full);
        } else {
            fs.unlinkSync(full);
            removed += 1;
        }
    }
    return removed;
}

async function run() {
    const dryRun = process.argv.includes("--dry-run");
    await connectDB();

    const db = mongoose.connection.db;
    const allCollections = (await db.listCollections().toArray())
        .map((c) => c.name)
        .filter((name) => !name.startsWith("system."))
        .sort();

    console.log(dryRun ? "=== DRY RUN (no data deleted) ===" : "=== RESETTING DATABASE ===");

    // 1. Users: keep strictly superadmin accounts
    const allUsers = await User.collection
        .find({}, { projection: { _id: 1, role: 1, name: 1 } })
        .toArray();
    const superAdminIds = [];
    const deleteUserIds = [];
    for (const u of allUsers) {
        const plainRole = decryptRoleForUser(u.role, u._id, { fallbackOnError: false });
        if (plainRole === "superadmin") superAdminIds.push(u._id);
        else deleteUserIds.push(u._id);
    }

    if (superAdminIds.length === 0) {
        throw new Error("SAFETY ABORT: No superadmin user found! Refusing to delete users.");
    }

    console.log(`users -> KEEP ${superAdminIds.length} superadmin(s), DELETE ${deleteUserIds.length} other user(s)`);
    if (!dryRun && deleteUserIds.length > 0) {
        await User.collection.deleteMany({ _id: { $in: deleteUserIds } });
    }

    // 2. All other collections
    for (const colName of allCollections) {
        if (KEEP_COLLECTIONS.has(colName)) {
            if (colName !== "users") {
                const count = await db.collection(colName).countDocuments();
                console.log(`${colName} -> KEEP (${count} docs)`);
            }
            continue;
        }
        const count = await db.collection(colName).countDocuments();
        if (dryRun) {
            console.log(`${colName} -> WOULD DELETE (${count} docs)`);
        } else {
            const res = await db.collection(colName).deleteMany({});
            console.log(`${colName} -> DELETED (${res.deletedCount} docs)`);
        }
    }

    // 3. Uploads cleanup (preserve product images referenced by kept `products`)
    if (fs.existsSync(uploadsRoot)) {
        for (const entry of fs.readdirSync(uploadsRoot, { withFileTypes: true })) {
            const full = path.join(uploadsRoot, entry.name);
            if (entry.isDirectory() && KEEP_UPLOAD_DIRS.has(entry.name)) {
                console.log(`uploads/${entry.name} -> KEEP (catalog product images)`);
                continue;
            }
            if (dryRun) {
                console.log(`uploads/${entry.name} -> WOULD DELETE`);
            } else if (entry.isDirectory()) {
                const n = removeFilesInDir(full);
                console.log(`uploads/${entry.name} -> DELETED (${n} files)`);
            } else {
                fs.unlinkSync(full);
                console.log(`uploads/${entry.name} -> DELETED (1 file)`);
            }
        }
    }

    console.log(dryRun ? "=== DRY RUN COMPLETE ===" : "=== DATABASE RESET COMPLETE ===");
    await mongoose.connection.close();
}

run().catch(async (error) => {
    console.error("Reset failed:", error.message || error);
    await mongoose.connection.close().catch(() => {});
    process.exit(1);
});
