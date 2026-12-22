const BLOCKED_PROBE_PATTERNS = [
    /(?:^|\/)\.env(?:\.|$|\/)/i,
    /(?:^|\/)\.git(?:\/|$)/i,
    /(?:^|\/)\.ht(?:access|passwd)/i,
    /(?:^|\/)(?:wp-admin|wp-login\.php|wp-content|wp-includes|xmlrpc\.php)(?:\/|$)/i,
    /(?:^|\/)(?:phpmyadmin|pma|adminer|cgi-bin|actuator|server-status)(?:\/|$)/i,
    /\.(?:php|asp|aspx|jsp|bak|sql|swp|ini|conf)$/i
];

export function blockSuspiciousProbes(req, res, next) {
    const rawUrl = req.originalUrl || req.url || "";

    // Reject null bytes and raw/encoded directory traversal attempts.
    if (
        rawUrl.includes("\0")
        || /%00/i.test(rawUrl)
        || /(?:^|\/)\.\.(?:\/|$)/.test(rawUrl)
        || /%2e%2e/i.test(rawUrl)
    ) {
        return res.status(400).json({
            success: false,
            message: "Invalid request."
        });
    }

    const pathname = rawUrl.split("?")[0];
    if (BLOCKED_PROBE_PATTERNS.some((pattern) => pattern.test(pathname))) {
        return res.status(404).json({
            success: false,
            message: "Route not found"
        });
    }

    return next();
}

export function preventParameterPollution(req, res, next) {
    if (req.query && typeof req.query === "object") {
        const cleaned = {};
        for (const [key, value] of Object.entries(req.query)) {
            if (Array.isArray(value)) {
                const last = value[value.length - 1];
                cleaned[key] = typeof last === "string" ? last : "";
            } else {
                cleaned[key] = value;
            }
        }
        req.query = cleaned;
    }
    return next();
}

/**
 * Silent honeypot trap check for public forms.
 * Real users never fill hidden trap fields; bots often auto-fill them.
 */
export function isHoneypotTriggered(body = {}) {
    if (!body || typeof body !== "object") return false;
    const trapValue = body.website_url ?? body.company_hp ?? body._gotcha;
    return typeof trapValue === "string" && trapValue.trim().length > 0;
}

export function isValidHttpUrl(value, { allowEmpty = true, maxLength = 2048 } = {}) {
    if (typeof value !== "string") return false;
    const trimmed = value.trim();
    if (!trimmed) return allowEmpty;
    if (trimmed.length > maxLength) return false;
    try {
        const parsed = new URL(trimmed);
        return parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch {
        return false;
    }
}
