import { decryptContactString, encryptContactString } from "../utils/contactDataEncryption.js";

const ENCRYPTED_PREFIX = "enc:v1:";
const MAX_VALUE_LENGTH = 10000;

function readValue(req, res) {
    const value = req.body?.value;
    if (typeof value !== "string" || !value.trim() || value.length > MAX_VALUE_LENGTH) {
        res.status(400).json({ success: false, message: `Enter a value of 1 to ${MAX_VALUE_LENGTH} characters.` });
        return null;
    }
    return value;
}

export function encryptAdminValue(req, res) {
    const value = readValue(req, res);
    if (value === null) return;

    try {
        const encryptedValue = encryptContactString(value.trim());
        if (!encryptedValue) {
            return res.status(400).json({ success: false, message: "This value could not be encrypted. Enter plain text." });
        }
        res.set("Cache-Control", "no-store");
        return res.json({ success: true, data: { value: encryptedValue } });
    } catch (error) {
        return res.status(500).json({ success: false, message: "Encryption is unavailable. Check the server encryption configuration." });
    }
}

export function decryptAdminValue(req, res) {
    const value = readValue(req, res);
    if (value === null) return;
    if (!value.startsWith(ENCRYPTED_PREFIX)) {
        return res.status(400).json({ success: false, message: "Enter an encrypted Blinq value beginning with enc:v1:." });
    }

    try {
        const decryptedValue = decryptContactString(value.trim());
        if (!decryptedValue) {
            return res.status(400).json({ success: false, message: "This encrypted value is invalid or cannot be decrypted." });
        }
        res.set("Cache-Control", "no-store");
        return res.json({ success: true, data: { value: decryptedValue } });
    } catch (error) {
        return res.status(400).json({ success: false, message: "This encrypted value is invalid or cannot be decrypted." });
    }
}
