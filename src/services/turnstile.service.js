const TEST_SECRET_KEY = "1x0000000000000000000000000000000AA";
const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export async function verifyTurnstileToken(token, remoteIp) {
    const isDevelopment = ["development", "test"].includes(process.env.NODE_ENV);
    const secret = process.env.TURNSTILE_SECRET_KEY?.trim()
        || (isDevelopment ? TEST_SECRET_KEY : "");
    if (!secret) return { configured: false, success: false };
    if (typeof token !== "string" || !token.trim() || token.length > 2048) {
        return { configured: true, success: false };
    }

    try {
        const response = await fetch(SITEVERIFY_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ secret, response: token, ...(remoteIp ? { remoteip: remoteIp } : {}) }),
            signal: AbortSignal.timeout(8000)
        });
        if (!response.ok) return { configured: true, unavailable: true, success: false };
        const result = await response.json();
        return { configured: true, success: result.success === true };
    } catch {
        return { configured: true, unavailable: true, success: false };
    }
}
