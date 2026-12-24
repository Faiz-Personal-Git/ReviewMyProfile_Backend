import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const stepSeconds = 30;

export function generateTotpSecret() {
    return randomBytes(20);
}

export function encodeBase32(input) {
    const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input);
    let bits = 0;
    let value = 0;
    let output = "";
    for (const byte of bytes) {
        value = (value << 8) | byte;
        bits += 8;
        while (bits >= 5) {
            output += alphabet[(value >>> (bits - 5)) & 31];
            bits -= 5;
        }
    }
    if (bits > 0) output += alphabet[(value << (5 - bits)) & 31];
    return output;
}

function decodeBase32(input) {
    const text = String(input || "").toUpperCase().replace(/[^A-Z2-7]/g, "");
    let bits = 0;
    let value = 0;
    const output = [];
    for (const character of text) {
        const index = alphabet.indexOf(character);
        if (index < 0) continue;
        value = (value << 5) | index;
        bits += 5;
        if (bits >= 8) {
            output.push((value >>> (bits - 8)) & 255);
            bits -= 8;
        }
    }
    return Buffer.from(output);
}

function codeForCounter(secret, counter) {
    const message = Buffer.alloc(8);
    message.writeBigUInt64BE(BigInt(counter));
    const digest = createHmac("sha1", secret).update(message).digest();
    const offset = digest[digest.length - 1] & 0x0f;
    const binary = digest.readUInt32BE(offset) & 0x7fffffff;
    return String(binary % 1_000_000).padStart(6, "0");
}

export function verifyTotpCodeWithStep(secretBase32, code, now = Date.now()) {
    if (!/^\d{6}$/.test(String(code || ""))) return { valid: false, step: null };
    const secret = decodeBase32(secretBase32);
    if (secret.length < 16) return { valid: false, step: null };
    const currentCounter = Math.floor(now / 1000 / stepSeconds);
    const submitted = Buffer.from(String(code));
    for (let drift = -1; drift <= 1; drift += 1) {
        const step = currentCounter + drift;
        const expected = Buffer.from(codeForCounter(secret, step));
        if (timingSafeEqual(expected, submitted)) return { valid: true, step };
    }
    return { valid: false, step: null };
}

export function verifyTotpCode(secretBase32, code, now = Date.now()) {
    return verifyTotpCodeWithStep(secretBase32, code, now).valid;
}

export function createTotpUri(secretBase32, account, issuer = "Blinq") {
    const label = encodeURIComponent(`${issuer}:${account}`);
    return `otpauth://totp/${label}?secret=${encodeURIComponent(secretBase32)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${stepSeconds}`;
}

export function generateRecoveryCodes(count = 8) {
    return Array.from({ length: count }, () => {
        const value = randomBytes(8).toString("hex").toUpperCase();
        return `${value.slice(0, 4)}-${value.slice(4, 8)}-${value.slice(8, 12)}-${value.slice(12)}`;
    });
}

export function hashRecoveryCode(code, secret) {
    const normalized = String(code || "").replace(/[^a-f\d]/gi, "").toUpperCase();
    if (!/^[A-F\d]{16}$/.test(normalized)) return "";
    return createHmac("sha256", secret).update(`blinq:totp-recovery:v1:${normalized}`).digest("hex");
}
