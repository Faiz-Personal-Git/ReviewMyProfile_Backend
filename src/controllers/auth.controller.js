import bcrypt from "bcryptjs";
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import User from "../models/user.model.js";
import { generateAccessToken } from "../utils/generateToken.js";
import { normalizePhoneNumber } from "../utils/contactDataEncryption.js";
import { sendEmail } from "../services/email.service.js";
import { passwordResetTemplate } from "../templates/email/passwordReset.template.js";
import { signInOtpTemplate } from "../templates/email/signInOtp.template.js";
import RefreshSession from "../models/refreshSession.model.js";
import MfaChallenge from "../models/mfaChallenge.model.js";
import { configuration } from "../config/configuration.js";
import { decryptContactString } from "../utils/contactDataEncryption.js";
import { hashRecoveryCode, verifyTotpCodeWithStep } from "../utils/totp.js";

const otpLifetimeMs = 10 * 60 * 1000;
const otpResendDelayMs = 60 * 1000;
const otpMaxAttempts = 5;
const refreshCookieName = "blinq_refresh";
const rememberMeLifetimeMs = 30 * 24 * 60 * 60 * 1000;
const browserSessionLifetimeMs = 24 * 60 * 60 * 1000;
const mfaChallengeLifetimeMs = 5 * 60 * 1000;
const mfaChallengeMaxAttempts = 5;

function refreshCookieOptions(expiresAt, rememberMe) {
    const options = {
        httpOnly: true,
        secure: configuration.node_env === "production",
        sameSite: configuration.node_env === "production" ? "none" : "lax",
        path: "/api/v1/auth",
    };
    if (rememberMe) options.maxAge = Math.max(0, expiresAt.getTime() - Date.now());
    return options;
}

function isAllowedBrowserOrigin(req) {
    const origin = req.get("origin");
    if (!origin) return false;
    const allowedOrigins = String(configuration.clientUrl || "").split(",").map((item) => {
        try { return new URL(item.trim()).origin; } catch { return ""; }
    }).filter(Boolean);
    return allowedOrigins.includes(origin);
}

function clearRefreshCookie(res) {
    res.clearCookie(refreshCookieName, refreshCookieOptions(new Date(0), false));
}

async function issueRefreshSession(user, res, rememberMe, expiresAt = null) {
    const token = randomBytes(48).toString("base64url");
    const expiry = expiresAt || new Date(Date.now() + (rememberMe ? rememberMeLifetimeMs : browserSessionLifetimeMs));
    await RefreshSession.create({
        tokenHash: createHash("sha256").update(token).digest("hex"),
        userId: user._id,
        rememberMe,
        expiresAt: expiry,
    });
    res.cookie(refreshCookieName, token, refreshCookieOptions(expiry, rememberMe));
}

function getSignInIdentifier(body = {}) {
    const identifier = String(body.identifier ?? body.email ?? body.phone ?? "").trim();
    if (!identifier) return { error: "Enter your email or phone number." };
    if (identifier.includes("@")) {
        const email = identifier.toLowerCase();
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? { email } : { error: "Enter a valid email address." };
    }
    const phone = normalizePhoneNumber(identifier);
    return /^\+?\d{7,15}$/.test(phone) ? { phone } : { error: "Enter a valid phone number." };
}

async function findSignInUser(identifier, options = {}) {
    return identifier.email
        ? User.findByEmail(identifier.email, options)
        : User.findByPhone(identifier.phone, options);
}

function otpHash(userId, code) {
    const secret = process.env.JWT_SECRET?.trim();
    if (!secret) throw new Error("JWT_SECRET must be configured before sign-in codes can be used.");
    return createHmac("sha256", secret)
        .update(`${userId}:${code}`)
        .digest("hex");
}

function safeHashEquals(left, right) {
    if (typeof left !== "string" || typeof right !== "string" || !/^[a-f\d]{64}$/i.test(left) || !/^[a-f\d]{64}$/i.test(right)) return false;
    return timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
}

async function createSignInSession(user, res, rememberMe = false) {
    await issueRefreshSession(user, res, rememberMe);
    return {
        user: {
            id: user._id,
            name: user.name,
            profilePhoto: user.profilePhoto || "",
            phoneCountryCode: user.phoneCountryCode || "+91",
            email: user.email,
            role: user.role,
            accountType: user.accountType,
            parentBusinessOwnerId: user.parentBusinessOwnerId
        },
        accessToken: generateAccessToken(user),
        tokenType: "Bearer",
        expiresIn: process.env.JWT_EXPIRES_IN || "15m"
    };
}

async function issueMfaChallenge(user, rememberMe = false) {
    const token = randomBytes(32).toString("base64url");
    await MfaChallenge.create({
        tokenHash: createHash("sha256").update(token).digest("hex"),
        userId: user._id,
        rememberMe,
        expiresAt: new Date(Date.now() + mfaChallengeLifetimeMs),
    });
    return {
        mfaRequired: true,
        challengeToken: token,
        expiresIn: "5m",
    };
}

function shouldRequireTotp(user) {
    return user?.twoFactorEnabled === true;
}

export const verifySignInTotp = async (req, res, next) => {
    try {
        const token = typeof req.body?.challengeToken === "string" ? req.body.challengeToken : "";
        const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
        if (token.length < 32 || token.length > 100 || code.length > 32) {
            return res.status(400).json({ success: false, message: "Enter your authenticator or recovery code." });
        }

        const tokenHash = createHash("sha256").update(token).digest("hex");
        const challenge = await MfaChallenge.findOne({
            tokenHash,
            consumedAt: null,
            expiresAt: { $gt: new Date() },
            attempts: { $lt: mfaChallengeMaxAttempts },
        });
        const invalidMessage = "That verification code is invalid or expired. Sign in again and try once more.";
        if (!challenge) return res.status(401).json({ success: false, message: invalidMessage });

        const user = await User.findById(challenge.userId).select("+twoFactorSecret +twoFactorRecoveryCodeHashes +twoFactorLastUsedStep");
        if (!user || !user.isActive || !shouldRequireTotp(user) || !user.twoFactorSecret) {
            return res.status(401).json({ success: false, message: invalidMessage });
        }

        const secret = decryptContactString(user.twoFactorSecret);
        const totpResult = verifyTotpCodeWithStep(secret, code);
        let valid = totpResult.valid;
        let usedStep = null;
        if (valid && user.twoFactorLastUsedStep !== null && user.twoFactorLastUsedStep >= totpResult.step) {
            valid = false;
        } else if (valid) {
            usedStep = totpResult.step;
        }
        let recoveryHash = "";
        if (!valid) {
            recoveryHash = hashRecoveryCode(code, configuration.jwtSecret);
            valid = Boolean(recoveryHash && user.twoFactorRecoveryCodeHashes.includes(recoveryHash));
            if (valid) {
                const consumedRecoveryCode = await User.updateOne(
                    { _id: user._id, twoFactorRecoveryCodeHashes: recoveryHash },
                    { $pull: { twoFactorRecoveryCodeHashes: recoveryHash } }
                );
                valid = consumedRecoveryCode.modifiedCount === 1;
            }
        }

        if (!valid) {
            await MfaChallenge.updateOne(
                { _id: challenge._id, consumedAt: null, attempts: { $lt: mfaChallengeMaxAttempts } },
                { $inc: { attempts: 1 } }
            );
            return res.status(401).json({ success: false, message: invalidMessage });
        }

        const consumed = await MfaChallenge.findOneAndUpdate(
            { _id: challenge._id, consumedAt: null, expiresAt: { $gt: new Date() }, attempts: { $lt: mfaChallengeMaxAttempts } },
            { $set: { consumedAt: new Date() } },
            { new: false }
        );
        if (!consumed) return res.status(401).json({ success: false, message: invalidMessage });

        if (usedStep !== null) {
            await User.updateOne({ _id: user._id }, { $set: { twoFactorLastUsedStep: usedStep } });
        }

        return res.status(200).json({
            success: true,
            message: "Sign in successful",
            data: await createSignInSession(user, res, challenge.rememberMe),
        });
    } catch (error) {
        next(error);
    }
};

function passwordResetUrl(token) {
    const configuredUrl = process.env.PASSWORD_RESET_URL?.trim();
    if (configuredUrl) return `${configuredUrl.replace(/\/+$/, "")}/${encodeURIComponent(token)}`;

    const frontendUrl = process.env.CLIENT_URL?.split(",")[0]?.trim() || "http://localhost:5173";
    return `${frontendUrl.replace(/\/+$/, "")}/reset-password/${encodeURIComponent(token)}`;
}

export const requestPasswordReset = async (req, res, next) => {
    try {
        const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
            return res.status(400).json({ success: false, message: "Enter a valid email address." });
        }

        if (!process.env.RESEND_API_KEY) {
            return res.status(503).json({ success: false, message: "Password reset email is not configured yet." });
        }

        const genericSuccessMessage = "If an account uses that email, a reset link has been sent.";
        const user = await User.findByEmail(email);
        if (!user || !user.isActive) {
            return res.status(200).json({
                success: true,
                message: genericSuccessMessage
            });
        }

        const token = randomBytes(32).toString("hex");
        const tokenHash = createHash("sha256").update(token).digest("hex");
        user.passwordResetTokenHash = tokenHash;
        user.passwordResetExpiresAt = new Date(Date.now() + 60 * 60 * 1000);
        await user.save();

        try {
            await sendEmail({
                to: email,
                ...passwordResetTemplate({ name: user.name, resetUrl: passwordResetUrl(token) })
            });
        } catch (emailError) {
            await User.updateOne(
                { _id: user._id, passwordResetTokenHash: tokenHash },
                { $unset: { passwordResetTokenHash: 1, passwordResetExpiresAt: 1 } }
            );
            throw emailError;
        }

        return res.status(200).json({
            success: true,
            message: genericSuccessMessage
        });
    } catch (error) {
        next(error);
    }
};

export const validatePasswordResetToken = async (req, res, next) => {
    try {
        const token = typeof req.body?.token === "string" ? req.body.token : "";
        if (!/^[a-f\d]{64}$/i.test(token)) {
            return res.status(400).json({ success: false, message: "This password reset link is invalid or expired." });
        }

        const tokenHash = createHash("sha256").update(token).digest("hex");
        const isValid = await User.exists({ passwordResetTokenHash: tokenHash, passwordResetExpiresAt: { $gt: new Date() }, isActive: true });
        if (!isValid) return res.status(400).json({ success: false, message: "This password reset link is invalid or expired." });

        return res.status(200).json({ success: true, data: { valid: true } });
    } catch (error) {
        next(error);
    }
};

export const resetPassword = async (req, res, next) => {
    try {
        const token = typeof req.body?.token === "string" ? req.body.token : "";
        const password = req.body?.password;
        if (!/^[a-f\d]{64}$/i.test(token)) {
            return res.status(400).json({ success: false, message: "This password reset link is invalid or expired." });
        }
        if (typeof password !== "string" || password.length < 8 || password.length > 128) {
            return res.status(400).json({ success: false, message: "Password must be between 8 and 128 characters." });
        }

        const tokenHash = createHash("sha256").update(token).digest("hex");
        const hashedPassword = await bcrypt.hash(password, 12);
        const updatedUser = await User.findOneAndUpdate(
            { passwordResetTokenHash: tokenHash, passwordResetExpiresAt: { $gt: new Date() }, isActive: true },
            { $set: { password: hashedPassword }, $unset: { passwordResetTokenHash: 1, passwordResetExpiresAt: 1 } },
            { new: true }
        ).select("_id");

        if (!updatedUser) {
            return res.status(400).json({ success: false, message: "This password reset link is invalid or expired." });
        }

        // Revoke all active refresh sessions so stolen sessions cannot persist after a password reset.
        await RefreshSession.updateMany(
            { userId: updatedUser._id, revokedAt: null },
            { $set: { revokedAt: new Date() } }
        );
        clearRefreshCookie(res);

        return res.status(200).json({ success: true, message: "Password updated. Sign in with your new password." });
    } catch (error) {
        next(error);
    }
};

// SIGN IN
export const signIn = async (req, res, next) => {
    try {
        const { identifier, email, phone, password } = req.body || {};
        const signInIdentifier = String(identifier ?? email ?? phone ?? "").trim();

        if (!signInIdentifier || signInIdentifier.length > 254 || typeof password !== "string" || !password || password.length > 128) {
            return res.status(400).json({
                success: false,
                message: "Email or phone number and password are required"
            });
        }

        const isEmail = signInIdentifier.includes("@");
        const normalizedIdentifier = isEmail
            ? signInIdentifier.toLowerCase()
            : normalizePhoneNumber(signInIdentifier);
        if (isEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedIdentifier)) {
            return res.status(400).json({ success: false, message: "Enter a valid email address or phone number." });
        }
        if (!isEmail && !/^\+?\d{7,15}$/.test(normalizedIdentifier)) {
            return res.status(400).json({ success: false, message: "Enter a valid email address or phone number." });
        }

        const user = isEmail
            ? await User.findByEmail(normalizedIdentifier, { includePassword: true })
            : await User.findByPhone(normalizedIdentifier, { includePassword: true });

        if (!user || !user.password) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password"
            });
        }

        if (!user.isActive) {
            return res.status(403).json({
                success: false,
                message: "Your account is inactive. Please contact support."
            });
        }

        const isPasswordValid = await bcrypt.compare(
            password,
            user.password
        );

        if (!isPasswordValid) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password"
            });
        }

        if (user.$locals.needsContactEncryptionMigration) {
            user.email = user.email;
            if (user.phone) user.phone = user.phone;
            if (user.businessProfile && Object.keys(user.businessProfile).length) {
                user.businessProfile = user.businessProfile;
            }
            await user.save();
        }

        const rememberMe = req.body?.rememberMe === true;
        if (shouldRequireTotp(user)) {
            return res.status(200).json({ success: true, message: "Authenticator verification required.", data: await issueMfaChallenge(user, rememberMe) });
        }
        return res.status(200).json({
            success: true,
            message: "Sign in successful",
            data: await createSignInSession(user, res, rememberMe)
        });
    } catch (error) {
        next(error);
    }
};

export const requestSignInOtp = async (req, res, next) => {
    try {
        if (!process.env.RESEND_API_KEY?.trim()) return res.status(503).json({ success: false, message: "Email sign-in codes are not configured yet." });
        const identifier = getSignInIdentifier(req.body || {});
        if (identifier.error) return res.status(400).json({ success: false, message: identifier.error });
        if (!identifier.email) return res.status(400).json({ success: false, message: "One-time sign-in codes are sent to email. Enter your email address." });

        const genericOtpMessage = "If an account exists with this email, a one-time sign-in code has been sent.";
        const user = await findSignInUser(identifier, { includeSignInOtp: true });
        if (!user || !user.isActive) return res.status(200).json({ success: true, message: genericOtpMessage });

        const lastSentAt = user.signInOtpLastSentAt ? new Date(user.signInOtpLastSentAt).getTime() : 0;
        if (Date.now() - lastSentAt < otpResendDelayMs) return res.status(429).json({ success: false, message: "Please wait before requesting another sign-in code." });

        const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
        user.signInOtpHash = otpHash(user._id, code);
        user.signInOtpExpiresAt = new Date(Date.now() + otpLifetimeMs);
        user.signInOtpAttempts = 0;
        user.signInOtpLastSentAt = new Date();
        await user.save();

        try {
            await sendEmail({ to: user.email, ...signInOtpTemplate({ name: user.name, code }) });
        } catch (emailError) {
            user.signInOtpHash = undefined;
            user.signInOtpExpiresAt = undefined;
            user.signInOtpAttempts = 0;
            await user.save();
            throw emailError;
        }

        return res.status(200).json({ success: true, message: genericOtpMessage });
    } catch (error) {
        next(error);
    }
};

export const verifySignInOtp = async (req, res, next) => {
    try {
        const identifier = getSignInIdentifier(req.body || {});
        const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
        if (identifier.error) return res.status(400).json({ success: false, message: identifier.error });
        if (!identifier.email) return res.status(400).json({ success: false, message: "One-time sign-in codes are sent to email. Enter your email address." });
        if (!/^\d{6}$/.test(code)) return res.status(400).json({ success: false, message: "Enter the six-digit code from your email." });

        const user = await findSignInUser(identifier, { includeSignInOtp: true });
        const invalidMessage = "That sign-in code is invalid or expired. Request a new code and try again.";
        if (!user || !user.signInOtpHash || !user.signInOtpExpiresAt || user.signInOtpAttempts >= otpMaxAttempts) {
            return res.status(401).json({ success: false, message: invalidMessage });
        }
        if (new Date(user.signInOtpExpiresAt).getTime() <= Date.now()) {
            await User.updateOne({ _id: user._id, signInOtpHash: user.signInOtpHash }, { $unset: { signInOtpHash: 1, signInOtpExpiresAt: 1 }, $set: { signInOtpAttempts: 0 } });
            return res.status(401).json({ success: false, message: invalidMessage });
        }
        if (!safeHashEquals(user.signInOtpHash, otpHash(user._id, code))) {
            await User.updateOne({ _id: user._id, signInOtpHash: user.signInOtpHash, signInOtpAttempts: { $lt: otpMaxAttempts } }, { $inc: { signInOtpAttempts: 1 } });
            await User.updateOne({ _id: user._id, signInOtpHash: user.signInOtpHash, signInOtpAttempts: { $gte: otpMaxAttempts } }, { $unset: { signInOtpHash: 1, signInOtpExpiresAt: 1 }, $set: { signInOtpAttempts: 0 } });
            return res.status(401).json({ success: false, message: invalidMessage });
        }
        if (!user.isActive) return res.status(403).json({ success: false, message: "Your account is inactive. Please contact support." });

        const consumed = await User.updateOne(
            { _id: user._id, signInOtpHash: user.signInOtpHash, signInOtpExpiresAt: { $gt: new Date() }, signInOtpAttempts: { $lt: otpMaxAttempts }, isActive: true },
            { $unset: { signInOtpHash: 1, signInOtpExpiresAt: 1, signInOtpLastSentAt: 1 }, $set: { signInOtpAttempts: 0 } }
        );
        if (consumed.modifiedCount !== 1) return res.status(401).json({ success: false, message: invalidMessage });
        const rememberMe = req.body?.rememberMe === true;
        if (shouldRequireTotp(user)) {
            return res.status(200).json({ success: true, message: "Authenticator verification required.", data: await issueMfaChallenge(user, rememberMe) });
        }
        return res.status(200).json({ success: true, message: "Sign in successful", data: await createSignInSession(user, res, rememberMe) });
    } catch (error) {
        next(error);
    }
};

export const refreshSignInSession = async (req, res, next) => {
    try {
        if (!isAllowedBrowserOrigin(req)) return res.status(403).json({ success: false, message: "This browser origin is not allowed." });
        const token = req.cookies?.[refreshCookieName];
        if (typeof token !== "string" || token.length < 32) {
            clearRefreshCookie(res);
            return res.status(401).json({ success: false, message: "Your sign-in session has expired." });
        }
        const tokenHash = createHash("sha256").update(token).digest("hex");
        const now = new Date();
        const refreshSession = await RefreshSession.findOneAndUpdate(
            { tokenHash, revokedAt: null, expiresAt: { $gt: now } },
            { $set: { revokedAt: now, lastUsedAt: now } },
            { new: false }
        );
        if (!refreshSession) {
            clearRefreshCookie(res);
            return res.status(401).json({ success: false, message: "Your sign-in session has expired." });
        }
        const user = await User.findById(refreshSession.userId);
        if (!user || !user.isActive) {
            clearRefreshCookie(res);
            return res.status(401).json({ success: false, message: "Your account is no longer available." });
        }
        await issueRefreshSession(user, res, refreshSession.rememberMe, refreshSession.expiresAt);
        return res.status(200).json({ success: true, data: {
            user: {
                id: user._id,
                name: user.name,
                profilePhoto: user.profilePhoto || "",
                phoneCountryCode: user.phoneCountryCode || "+91",
                email: user.email,
                role: user.role,
                accountType: user.accountType,
                parentBusinessOwnerId: user.parentBusinessOwnerId,
            },
            accessToken: generateAccessToken(user),
            tokenType: "Bearer",
            expiresIn: process.env.JWT_EXPIRES_IN || "15m",
        } });

    } catch (error) {
        next(error);
    }
};

// Shared Google ID token verifier (reused by auth sign-in & settings account link)
export async function verifyGoogleIdToken(credential) {
    const expectedClientId = String(process.env.GOOGLE_CLIENT_ID || "").trim();
    if (!expectedClientId) {
        return { status: 503, error: "Google Sign-In is not configured yet. Set GOOGLE_CLIENT_ID in backend .env." };
    }
    const token = typeof credential === "string" ? credential.trim() : "";
    if (!token || token.length < 40) {
        return { status: 400, error: "Missing Google sign-in token." };
    }
    const verifyRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token)}`
    );
    if (!verifyRes.ok) {
        return { status: 401, error: "Could not verify Google account. Please try again." };
    }
    const payload = await verifyRes.json();
    const issuer = String(payload.iss || "");
    const emailVerified = payload.email_verified === true || payload.email_verified === "true";
    const expMs = Number(payload.exp || 0) * 1000;
    const email = String(payload.email || "").trim().toLowerCase();
    const sub = String(payload.sub || "").trim();

    if (
        !sub ||
        payload.aud !== expectedClientId ||
        (issuer !== "accounts.google.com" && issuer !== "https://accounts.google.com") ||
        !emailVerified ||
        !email ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        !Number.isFinite(expMs) ||
        expMs <= Date.now()
    ) {
        return { status: 401, error: "Invalid or expired Google sign-in token." };
    }

    return {
        sub,
        email,
        name: String(payload.name || payload.given_name || email.split("@")[0]).trim().slice(0, 120),
        picture: String(payload.picture || "").trim(),
    };
}

// SIGN IN / SIGN UP WITH GOOGLE (ID Token verification)
export const signInWithGoogle = async (req, res, next) => {
    try {
        const verified = await verifyGoogleIdToken(req.body?.credential);
        if (verified.error) {
            return res.status(verified.status).json({ success: false, message: verified.error });
        }

        const rememberMe = Boolean(req.body?.rememberMe);
        const { sub: googleId, email, name: googleName, picture: googlePicture } = verified;

        // 1. Check by linked googleId first (supports connecting a different Gmail in Settings)
        let user = await User.findOne({ googleId }).select("+googleId");
        let isNewUser = false;

        // 2. Fallback to matching primary email (auto-links Google to existing account)
        if (!user) {
            user = await User.findByEmail(email);
            if (user) {
                if (!user.isActive) {
                    return res.status(403).json({
                        success: false,
                        message: "This account is inactive. Please contact support.",
                    });
                }
                user.googleId = googleId;
                user.googleEmail = email;
                if (!user.profilePhoto && googlePicture) {
                    user.profilePhoto = googlePicture;
                }
                await user.save();
            }
        }

        if (user) {
            if (!user.isActive) {
                return res.status(403).json({
                    success: false,
                    message: "This account is inactive. Please contact support.",
                });
            }
            if (!user.profilePhoto && googlePicture) {
                user.profilePhoto = googlePicture;
                await user.save();
            }
        } else {
            const randomPassword = randomBytes(32).toString("base64url");
            const hashedPassword = await bcrypt.hash(randomPassword, 12);
            user = await User.create({
                name: googleName,
                email,
                googleId,
                googleEmail: email,
                profilePhoto: googlePicture,
                password: hashedPassword,
                role: "user",
                accountType: "standard",
                isActive: true,
                legalConsentAcceptedAt: new Date(),
            });
            isNewUser = true;
        }

        const sessionData = await createSignInSession(user, res, rememberMe);
        return res.status(isNewUser ? 201 : 200).json({
            success: true,
            message: isNewUser ? "Account created with Google." : "Signed in with Google.",
            data: sessionData,
        });
    } catch (error) {
        next(error);
    }
};

// SIGN OUT
export const signOut = async (req, res, next) => {
    try {
        if (!isAllowedBrowserOrigin(req)) return res.status(403).json({ success: false, message: "This browser origin is not allowed." });
        const token = req.cookies?.[refreshCookieName];
        if (typeof token === "string" && token.length >= 32) {
            const tokenHash = createHash("sha256").update(token).digest("hex");
            await RefreshSession.updateOne({ tokenHash, revokedAt: null }, { $set: { revokedAt: new Date() } });
        }
        clearRefreshCookie(res);
        return res.status(200).json({ success: true, message: "Sign out successful" });
    } catch (error) { next(error); }
};
