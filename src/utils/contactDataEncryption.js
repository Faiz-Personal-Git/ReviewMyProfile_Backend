import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

const ENCRYPTED_PREFIX = "enc:v1:";
const AAD = Buffer.from("blinq:contact-data:v1");
const SENSITIVE_FIELD = /(email|e-?mail|phone|mobile|telephone|(?:emergency|alternate|secondary|primary|owner|contact|whatsapp)[_-]?(?:contact)?[_-]?number|(?:^|[_-])tel(?:ephone)?(?:[_-]?(?:number|no|num))?$)/i;

function isSensitiveField(fieldName) {
    return fieldName === "contact" || SENSITIVE_FIELD.test(fieldName);
}

function isLookupField(fieldName) {
    return fieldName === "emailLookup" || fieldName === "phoneLookup";
}

let cachedKey;

function encryptionKey() {
    if (cachedKey) return cachedKey;

    const configured = process.env.CONTACT_DATA_ENCRYPTION_KEY?.trim();
    if (!configured) {
        throw new Error("CONTACT_DATA_ENCRYPTION_KEY must be configured before saving contact data.");
    }

    const key = /^[\da-f]{64}$/i.test(configured)
        ? Buffer.from(configured, "hex")
        : Buffer.from(configured, "base64");
    if (key.length !== 32) {
        throw new Error("CONTACT_DATA_ENCRYPTION_KEY must be a 32-byte base64 or 64-character hex key.");
    }

    cachedKey = key;
    return cachedKey;
}

export function assertContactDataEncryptionConfigured() {
    encryptionKey();
}

export function encryptContactString(value) {
    if (value === null || value === undefined || value === "") return value;
    const plaintext = String(value);
    if (plaintext.startsWith(ENCRYPTED_PREFIX)) {
        try {
            decryptContactString(plaintext);
            return plaintext;
        } catch (error) {
            // Do not encrypt an unreadable ciphertext as if it were plaintext.
            // Clearing it lets a user replace a legacy damaged contact value.
            return "";
        }
    }

    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
    cipher.setAAD(AAD);
    const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();

    return `${ENCRYPTED_PREFIX}${iv.toString("hex")}:${tag.toString("hex")}:${ciphertext.toString("base64url")}`;
}

function normalizeContactValue(fieldName, value) {
    if (typeof value !== "string") return value;
    // Query middleware encrypts first, then Mongoose runs path setters.
    // Keep ciphertext byte-for-byte intact so email normalization cannot
    // invalidate the authenticated encryption payload.
    if (value.startsWith(ENCRYPTED_PREFIX)) return value;
    const trimmed = value.trim();
    return /email|e-?mail/i.test(fieldName) ? trimmed.toLowerCase() : trimmed;
}

export function decryptContactString(value) {
    if (typeof value !== "string" || !value.startsWith(ENCRYPTED_PREFIX)) return value;

    const [ivHex, tagHex, ciphertext] = value.slice(ENCRYPTED_PREFIX.length).split(":");
    if (!ivHex || !tagHex || ciphertext === undefined) {
        return "";
    }

    try {
        const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivHex, "hex"));
        decipher.setAAD(AAD);
        decipher.setAuthTag(Buffer.from(tagHex, "hex"));
        return Buffer.concat([
            decipher.update(Buffer.from(ciphertext, "base64url")),
            decipher.final()
        ]).toString("utf8");
    } catch (error) {
        if (error.message?.startsWith("CONTACT_DATA_ENCRYPTION_KEY")) throw error;
        return "";
    }
}

export function emailLookupHash(email) {
    const lookupKey = createHmac("sha256", encryptionKey()).update("blinq:email-lookup:v1").digest();
    return createHmac("sha256", lookupKey).update(String(email).trim().toLowerCase()).digest("hex");
}

export function normalizePhoneNumber(phone) {
    return String(phone || "").trim().replace(/[\s().-]/g, "");
}

export function phoneLookupHash(phone) {
    const lookupKey = createHmac("sha256", encryptionKey()).update("blinq:phone-lookup:v1").digest();
    return createHmac("sha256", lookupKey).update(normalizePhoneNumber(phone)).digest("hex");
}

export function transformContactFields(value, transformString, parentKey = "") {
    if (Array.isArray(value)) {
        return value.map((item) => transformContactFields(item, transformString, parentKey));
    }
    if (!value || typeof value !== "object" || value instanceof Date || Buffer.isBuffer(value) || value._bsontype) {
        return isSensitiveField(parentKey) && (typeof value === "string" || typeof value === "number")
            ? transformString(String(value))
            : value;
    }

    const transformed = {};
    for (const [key, child] of Object.entries(value)) {
        if (!isLookupField(key) && isSensitiveField(key) && (typeof child === "string" || typeof child === "number")) {
            transformed[key] = transformString(String(child));
        } else {
            transformed[key] = transformContactFields(child, transformString, key);
        }
    }
    return transformed;
}

export function collectContactFieldUpdates(document, path = "", updates = {}) {
    if (!document || typeof document !== "object" || document instanceof Date || Buffer.isBuffer(document) || document._bsontype) {
        return updates;
    }

    if (Array.isArray(document)) {
        document.forEach((item, index) => collectContactFieldUpdates(item, path ? `${path}.${index}` : String(index), updates));
        return updates;
    }

    for (const [key, value] of Object.entries(document)) {
        const childPath = path ? `${path}.${key}` : key;
        if (!isLookupField(key) && isSensitiveField(key) && (typeof value === "string" || typeof value === "number")) {
            updates[childPath] = encryptContactString(String(value));
        } else if (value && typeof value === "object") {
            collectContactFieldUpdates(value, childPath, updates);
        }
    }
    return updates;
}

export function protectContactData(schema) {
    schema.eachPath((fieldName, fieldType) => {
        if (isLookupField(fieldName)) return;

        if (fieldType.instance === "String" && isSensitiveField(fieldName)) {
            fieldType.setters = [(value) => encryptContactString(normalizeContactValue(fieldName, value))];
            fieldType.get((value) => decryptContactString(value));
        } else if (fieldType.instance === "Mixed" || (fieldType.instance === "Array" && fieldType.caster?.instance === "Mixed")) {
            const existingSetters = fieldType.setters.slice();
            fieldType.setters = [
                (value) => transformContactFields(value, encryptContactString),
                ...existingSetters
            ];
            fieldType.get((value) => transformContactFields(value, decryptContactString));
        }
    });

    schema.set("toJSON", { ...schema.get("toJSON"), getters: true });
    schema.set("toObject", { ...schema.get("toObject"), getters: true });

    schema.pre(["updateOne", "updateMany", "findOneAndUpdate", "replaceOne"], function encryptContactUpdate() {
        const update = this.getUpdate();
        if (!update) return;

        if (Array.isArray(update)) {
            this.setUpdate(update.map((stage) => transformContactFields(stage, encryptContactString)));
            return;
        }

        const transformed = transformContactFields(update, encryptContactString);
        this.setUpdate(transformed);
    });
}
