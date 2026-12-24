import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ENCRYPTED_ROLE_PREFIX = "enc:role:v1:";
export const ALLOWED_ROLES = new Set(["user", "admin", "superadmin"]);

let cachedRoleKey;

function roleEncryptionKey() {
    if (cachedRoleKey) return cachedRoleKey;

    const configured = process.env.CONTACT_DATA_ENCRYPTION_KEY?.trim();
    if (!configured) {
        throw new Error("CONTACT_DATA_ENCRYPTION_KEY must be configured before encrypting user roles.");
    }

    const key = /^[\da-f]{64}$/i.test(configured)
        ? Buffer.from(configured, "hex")
        : Buffer.from(configured, "base64");
    if (key.length !== 32) {
        throw new Error("CONTACT_DATA_ENCRYPTION_KEY must be a 32-byte base64 or 64-character hex key.");
    }

    cachedRoleKey = key;
    return cachedRoleKey;
}

function aadForUser(userId) {
    return Buffer.from(`blinq:user-role:v1:${String(userId || "")}`, "utf8");
}

export function isEncryptedRole(value) {
    return typeof value === "string" && value.startsWith(ENCRYPTED_ROLE_PREFIX);
}

/**
 * Encrypts a user role with AES-256-GCM bound to the user's _id via AAD.
 * Copying an encrypted superadmin role onto another user's document will fail
 * authentication tag verification and safely fall back to "user".
 */
export function encryptRoleForUser(value, userId) {
    const raw = typeof value === "string" ? value.trim() : "user";
    if (!userId) return raw;

    if (isEncryptedRole(raw)) {
        const decrypted = decryptRoleForUser(raw, userId, { fallbackOnError: false });
        if (decrypted && ALLOWED_ROLES.has(decrypted)) return raw;
        return encryptRoleForUser("user", userId);
    }

    const safeRole = ALLOWED_ROLES.has(raw) ? raw : "user";
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", roleEncryptionKey(), iv);
    cipher.setAAD(aadForUser(userId));
    const ciphertext = Buffer.concat([cipher.update(safeRole, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${ENCRYPTED_ROLE_PREFIX}${iv.toString("hex")}:${tag.toString("hex")}:${ciphertext.toString("base64url")}`;
}

export function decryptRoleForUser(value, userId, { fallbackOnError = true } = {}) {
    if (typeof value !== "string" || !value) {
        return fallbackOnError ? "user" : "";
    }

    // Legacy plaintext support before running `npm run encrypt:roles`.
    if (!isEncryptedRole(value)) {
        if (ALLOWED_ROLES.has(value)) return value;
        return fallbackOnError ? "user" : "";
    }

    const [ivHex, tagHex, ciphertext] = value.slice(ENCRYPTED_ROLE_PREFIX.length).split(":");
    if (!ivHex || !tagHex || ciphertext === undefined || !userId) {
        return fallbackOnError ? "user" : "";
    }

    try {
        const decipher = createDecipheriv(
            "aes-256-gcm",
            roleEncryptionKey(),
            Buffer.from(ivHex, "hex")
        );
        decipher.setAAD(aadForUser(userId));
        decipher.setAuthTag(Buffer.from(tagHex, "hex"));
        const plaintext = Buffer.concat([
            decipher.update(Buffer.from(ciphertext, "base64url")),
            decipher.final(),
        ]).toString("utf8");
        return ALLOWED_ROLES.has(plaintext) ? plaintext : fallbackOnError ? "user" : "";
    } catch {
        // Tampered or copied ciphertext from another user => fail closed to lowest privilege.
        return fallbackOnError ? "user" : "";
    }
}
