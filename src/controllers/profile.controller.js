import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";
import sharp from "sharp";
import RefreshSession from "../models/refreshSession.model.js";
import User from "../models/user.model.js";
import { decryptContactString, encryptContactString, normalizePhoneNumber } from "../utils/contactDataEncryption.js";
import { configuration } from "../config/configuration.js";
import { sendEmail } from "../services/email.service.js";
import { createTotpUri, encodeBase32, generateRecoveryCodes, generateTotpSecret, hashRecoveryCode, verifyTotpCode } from "../utils/totp.js";
import { verifyGoogleIdToken } from "./auth.controller.js";

const profileDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../uploads/profiles");

function profileData(user) {
    return {
        id: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone || "",
        phoneCountryCode: user.phoneCountryCode || "+91",
        profilePhoto: user.profilePhoto || "",
        role: user.role,
        accountType: user.accountType,
        parentBusinessOwnerId: user.parentBusinessOwnerId,
        twoFactorEnabled: user.twoFactorEnabled === true,
        twoFactorRecoveryCodesRemaining: Array.isArray(user.twoFactorRecoveryCodeHashes) ? user.twoFactorRecoveryCodeHashes.length : 0,
        googleConnected: Boolean(user.googleId || user.googleEmail),
        googleEmail: user.googleEmail || "",
        updatedAt: user.updatedAt,
    };
}

async function sendTwoFactorSecurityAlert(user, subject, message) {
    if (!process.env.RESEND_API_KEY?.trim() || !user?.email) return;
    try {
        await sendEmail({
            to: user.email,
            subject,
            text: `Hello ${user.name || "there"},\n\n${message}\n\nIf you did not make this change, reset your password immediately and contact Blinq Support.`,
            html: `<div style="font-family:Arial,sans-serif;color:#1e1d1a;line-height:1.5;">
                <p>Hello <strong>${String(user.name || "there").replaceAll("<", "&lt;")}</strong>,</p>
                <p>${String(message).replaceAll("<", "&lt;")}</p>
                <p style="color:#6f6a5f;font-size:13px;">If you did not make this change, reset your password immediately and contact Blinq Support.</p>
            </div>`,
        });
    } catch {
        // Non-blocking security email alert
    }
}

async function removeStoredPhoto(photoPath) {
    if (typeof photoPath !== "string" || !photoPath.startsWith("/uploads/profiles/")) return;
    const filename = path.basename(photoPath);
    if (!filename || filename === "." || filename === "..") return;
    await unlink(path.join(profileDirectory, filename)).catch(() => {});
}

export async function getMyProfile(req, res, next) {
    try {
        const user = await User.findById(req.user.id).select("name email phone phoneCountryCode profilePhoto role accountType parentBusinessOwnerId twoFactorEnabled +twoFactorRecoveryCodeHashes +googleId googleEmail updatedAt");
        if (!user) return res.status(404).json({ success: false, message: "Account was not found." });
        return res.status(200).json({ success: true, data: profileData(user) });
    } catch (error) {
        next(error);
    }
}

export async function startMyTwoFactorSetup(req, res, next) {
    try {
        const password = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
        if (!password || password.length > 128) return res.status(400).json({ success: false, message: "Enter your current password to set up two-factor authentication." });
        const user = await User.findById(req.user.id).select("+password +twoFactorEnabled +twoFactorPendingSecret +twoFactorPendingExpiresAt");
        if (!user) return res.status(404).json({ success: false, message: "Account was not found." });
        if (user.twoFactorEnabled) return res.status(409).json({ success: false, message: "Two-factor authentication is already enabled." });
        if (!await bcrypt.compare(password, user.password)) return res.status(400).json({ success: false, message: "Your current password is incorrect." });

        const secret = encodeBase32(generateTotpSecret());
        const uri = createTotpUri(secret, user.email || user._id.toString());
        const qrCodeDataUrl = await QRCode.toDataURL(uri, { errorCorrectionLevel: "M", margin: 1, width: 240 });
        user.twoFactorPendingSecret = encryptContactString(secret);
        user.twoFactorPendingExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
        await user.save();
        return res.status(200).json({ success: true, message: "Scan the QR code, then enter the six-digit code from your authenticator app.", data: { qrCodeDataUrl, secret, expiresIn: "10m" } });
    } catch (error) {
        next(error);
    }
}

export async function enableMyTwoFactor(req, res, next) {
    try {
        const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
        if (!/^\d{6}$/.test(code)) return res.status(400).json({ success: false, message: "Enter the six-digit authenticator code." });
        const user = await User.findById(req.user.id).select("+twoFactorEnabled +twoFactorPendingSecret +twoFactorPendingExpiresAt +twoFactorRecoveryCodeHashes");
        if (!user) return res.status(404).json({ success: false, message: "Account was not found." });
        if (user.twoFactorEnabled) return res.status(409).json({ success: false, message: "Two-factor authentication is already enabled." });
        if (!user.twoFactorPendingSecret || !user.twoFactorPendingExpiresAt || user.twoFactorPendingExpiresAt <= new Date()) {
            return res.status(410).json({ success: false, message: "Your setup session expired. Start two-factor setup again." });
        }
        const pendingSecret = decryptContactString(user.twoFactorPendingSecret);
        if (!verifyTotpCode(pendingSecret, code)) return res.status(400).json({ success: false, message: "That authenticator code did not match. Check the code and try again." });

        const recoveryCodes = generateRecoveryCodes();
        user.twoFactorSecret = user.twoFactorPendingSecret;
        user.twoFactorEnabled = true;
        user.twoFactorPendingSecret = "";
        user.twoFactorPendingExpiresAt = null;
        user.twoFactorRecoveryCodeHashes = recoveryCodes.map((recoveryCode) => hashRecoveryCode(recoveryCode, configuration.jwtSecret));
        user.twoFactorLastUsedStep = null;
        await user.save();
        const currentRefreshToken = req.cookies?.blinq_refresh;
        const revokeFilter = { userId: user._id, revokedAt: null };
        if (typeof currentRefreshToken === "string" && currentRefreshToken.length >= 32) {
            revokeFilter.tokenHash = { $ne: createHash("sha256").update(currentRefreshToken).digest("hex") };
        }
        await RefreshSession.updateMany(revokeFilter, { $set: { revokedAt: new Date() } });
        void sendTwoFactorSecurityAlert(user, "Two-factor authentication enabled — Blinq", "Two-factor authentication (authenticator app) was just enabled on your Blinq account.");
        return res.status(200).json({ success: true, message: "Two-factor authentication is now enabled.", data: { twoFactorEnabled: true, recoveryCodes, twoFactorRecoveryCodesRemaining: recoveryCodes.length } });
    } catch (error) {
        next(error);
    }
}

export async function regenerateMyRecoveryCodes(req, res, next) {
    try {
        const password = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
        const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
        if (!password || password.length > 128 || !/^\d{6}$/.test(code)) {
            return res.status(400).json({ success: false, message: "Enter your current password and a 6-digit authenticator code." });
        }
        const user = await User.findById(req.user.id).select("+password +twoFactorEnabled +twoFactorSecret +twoFactorRecoveryCodeHashes");
        if (!user) return res.status(404).json({ success: false, message: "Account was not found." });
        if (!user.twoFactorEnabled || !user.twoFactorSecret) {
            return res.status(409).json({ success: false, message: "Enable two-factor authentication first." });
        }
        if (!await bcrypt.compare(password, user.password)) {
            return res.status(400).json({ success: false, message: "Your current password is incorrect." });
        }
        if (!verifyTotpCode(decryptContactString(user.twoFactorSecret), code)) {
            return res.status(400).json({ success: false, message: "That authenticator code did not match." });
        }

        const recoveryCodes = generateRecoveryCodes();
        user.twoFactorRecoveryCodeHashes = recoveryCodes.map((recoveryCode) => hashRecoveryCode(recoveryCode, configuration.jwtSecret));
        await user.save();
        void sendTwoFactorSecurityAlert(user, "Recovery codes regenerated — Blinq", "New two-factor recovery codes were generated for your Blinq account. Previous codes are no longer valid.");
        return res.status(200).json({
            success: true,
            message: "New recovery codes generated. Save them securely.",
            data: { recoveryCodes, twoFactorRecoveryCodesRemaining: recoveryCodes.length },
        });
    } catch (error) {
        next(error);
    }
}

export async function disableMyTwoFactor(req, res, next) {
    try {
        const password = typeof req.body?.currentPassword === "string" ? req.body.currentPassword : "";
        const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
        if (!password || password.length > 128 || !code || code.length > 32) return res.status(400).json({ success: false, message: "Enter your current password and an authenticator or recovery code." });
        const user = await User.findById(req.user.id).select("+password +twoFactorEnabled +twoFactorSecret +twoFactorRecoveryCodeHashes");
        if (!user) return res.status(404).json({ success: false, message: "Account was not found." });
        if (!user.twoFactorEnabled || !user.twoFactorSecret) return res.status(409).json({ success: false, message: "Two-factor authentication is not enabled." });
        if (!await bcrypt.compare(password, user.password)) return res.status(400).json({ success: false, message: "Your current password is incorrect." });

        let verified = verifyTotpCode(decryptContactString(user.twoFactorSecret), code);
        if (!verified) {
            const recoveryHash = hashRecoveryCode(code, configuration.jwtSecret);
            if (recoveryHash && user.twoFactorRecoveryCodeHashes.includes(recoveryHash)) {
                const consumed = await User.updateOne({ _id: user._id, twoFactorRecoveryCodeHashes: recoveryHash }, { $pull: { twoFactorRecoveryCodeHashes: recoveryHash } });
                verified = consumed.modifiedCount === 1;
            }
        }
        if (!verified) return res.status(400).json({ success: false, message: "That authenticator or recovery code is invalid." });

        user.twoFactorEnabled = false;
        user.twoFactorSecret = "";
        user.twoFactorPendingSecret = "";
        user.twoFactorPendingExpiresAt = null;
        user.twoFactorRecoveryCodeHashes = [];
        user.twoFactorLastUsedStep = null;
        await user.save();
        void sendTwoFactorSecurityAlert(user, "Two-factor authentication disabled — Blinq", "Two-factor authentication was disabled on your Blinq account.");
        return res.status(200).json({ success: true, message: "Two-factor authentication has been disabled.", data: { twoFactorEnabled: false, twoFactorRecoveryCodesRemaining: 0 } });
    } catch (error) {
        next(error);
    }
}

export async function updateMyProfile(req, res, next) {
    try {
        const { name, email, phone, phoneCountryCode, profilePhoto } = req.body || {};
        if (name === undefined && email === undefined && phone === undefined && phoneCountryCode === undefined && profilePhoto === undefined) {
            return res.status(400).json({ success: false, message: "Update at least one profile field." });
        }

        const user = await User.findById(req.user.id);
        if (!user) return res.status(404).json({ success: false, message: "Account was not found." });
        if (name !== undefined) {
            if (typeof name !== "string" || !name.trim() || name.trim().length > 120) return res.status(400).json({ success: false, message: "Enter a valid name (up to 120 characters)." });
            user.name = name.trim();
        }
        if (email !== undefined) {
            if (typeof email !== "string" || email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
                return res.status(400).json({ success: false, message: "Enter a valid email address." });
            }
            const normalizedEmail = email.trim().toLowerCase();
            const existingUser = await User.findByEmail(normalizedEmail);
            if (existingUser && String(existingUser._id) !== String(user._id)) {
                return res.status(409).json({ success: false, message: "That email address is already registered." });
            }
            user.email = normalizedEmail;
        }
        if (phone !== undefined || phoneCountryCode !== undefined) {
            const nationalPhone = typeof phone === "string" ? phone.replace(/\D/g, "") : String(user.phone || "").replace(/\D/g, "");
            const countryCode = String(phoneCountryCode ?? user.phoneCountryCode ?? "+91");
            const normalizedCountryCode = `+${countryCode.replace(/\D/g, "")}`;
            const fullPhone = normalizePhoneNumber(`${normalizedCountryCode}${nationalPhone}`);
            if (phone !== undefined && typeof phone !== "string") return res.status(400).json({ success: false, message: "Enter a valid phone number." });
            if (nationalPhone.length > 15 || (nationalPhone && (nationalPhone.length < 4 || !/^\+\d{1,4}$/.test(normalizedCountryCode) || !/^\+\d{7,15}$/.test(fullPhone)))) return res.status(400).json({ success: false, message: "Enter a valid phone number with its country code." });
            if (fullPhone && await User.existsByPhone(fullPhone, { excludeUserId: user._id })) return res.status(409).json({ success: false, message: "That phone number is already registered." });
            user.phone = nationalPhone;
            user.phoneCountryCode = normalizedCountryCode;
        }
        if (profilePhoto !== undefined) {
            if (typeof profilePhoto !== "string" || profilePhoto.length > 2000) return res.status(400).json({ success: false, message: "Profile photo link is invalid or too long." });
            if (profilePhoto && !profilePhoto.startsWith("/uploads/profiles/") && !/^https?:\/\//i.test(profilePhoto)) return res.status(400).json({ success: false, message: "Use a public image URL beginning with https:// or http://." });
            const previousPhoto = user.profilePhoto;
            user.profilePhoto = profilePhoto.trim();
            if (previousPhoto !== user.profilePhoto) await removeStoredPhoto(previousPhoto);
        }

        await user.save();
        return res.status(200).json({ success: true, message: "Profile updated successfully.", data: profileData(user) });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ success: false, message: "That email address or phone number is already registered." });
        next(error);
    }
}

export async function changeMyPassword(req, res, next) {
    try {
        const { currentPassword, newPassword } = req.body || {};
        if (typeof currentPassword !== "string" || !currentPassword || currentPassword.length > 128 || typeof newPassword !== "string" || !newPassword) {
            return res.status(400).json({ success: false, message: "Enter your current password and a new password." });
        }
        if (newPassword.length < 8 || newPassword.length > 128) return res.status(400).json({ success: false, message: "New password must be between 8 and 128 characters." });

        const user = await User.findById(req.user.id).select("+password");
        if (!user) return res.status(404).json({ success: false, message: "Account was not found." });
        if (!await bcrypt.compare(currentPassword, user.password)) {
            return res.status(400).json({ success: false, message: "Your current password is incorrect." });
        }
        if (await bcrypt.compare(newPassword, user.password)) {
            return res.status(400).json({ success: false, message: "Choose a password you have not used before." });
        }

        user.password = await bcrypt.hash(newPassword, 12);
        await user.save();

        // Revoke all other active refresh sessions on password change.
        const currentRefreshToken = req.cookies?.blinq_refresh;
        const revokeFilter = { userId: user._id, revokedAt: null };
        if (typeof currentRefreshToken === "string" && currentRefreshToken.length >= 32) {
            revokeFilter.tokenHash = { $ne: createHash("sha256").update(currentRefreshToken).digest("hex") };
        }
        await RefreshSession.updateMany(revokeFilter, { $set: { revokedAt: new Date() } });

        return res.status(200).json({ success: true, message: "Password changed successfully." });
    } catch (error) {
        next(error);
    }
}

export async function uploadMyProfilePhoto(req, res, next) {
    let writtenPath = "";
    try {
        if (!req.file) return res.status(400).json({ success: false, message: "Choose a profile photo to upload." });
        const user = await User.findById(req.user.id);
        if (!user) return res.status(404).json({ success: false, message: "Account was not found." });

        const compressedImage = await sharp(req.file.buffer, { limitInputPixels: 40_000_000 })
            .rotate()
            .resize({ width: 800, height: 800, fit: "cover", position: "attention", withoutEnlargement: true })
            .webp({ quality: 82, effort: 4 })
            .toBuffer();
        await mkdir(profileDirectory, { recursive: true });
        const filename = `${randomBytes(16).toString("hex")}.webp`;
        writtenPath = path.join(profileDirectory, filename);
        await writeFile(writtenPath, compressedImage, { flag: "wx" });

        const previousPhoto = user.profilePhoto;
        user.profilePhoto = `/uploads/profiles/${filename}`;
        await user.save();
        if (previousPhoto !== user.profilePhoto) await removeStoredPhoto(previousPhoto);
        return res.status(200).json({ success: true, message: "Profile photo uploaded and compressed successfully.", data: profileData(user) });
    } catch (error) {
        if (writtenPath) await unlink(writtenPath).catch(() => {});
        if (error.name === "Error" && /unsupported image format|Input buffer contains|pixel limit/i.test(error.message)) {
            error.statusCode = 400;
            error.message = "This image could not be processed. Choose a valid JPG, PNG, or WebP file.";
        }
        next(error);
    }
}
export async function linkMyGoogleAccount(req, res, next) {
    try {
        const verified = await verifyGoogleIdToken(req.body?.credential);
        if (verified.error) {
            return res.status(verified.status).json({ success: false, message: verified.error });
        }

        const { sub: googleId, email: googleEmail } = verified;
        const user = await User.findById(req.user.id).select("+googleId +twoFactorRecoveryCodeHashes");
        if (!user) return res.status(404).json({ success: false, message: "Account was not found." });

        const existingByGoogleId = await User.findOne({ googleId, _id: { $ne: user._id } }).select("_id");
        if (existingByGoogleId) {
            return res.status(409).json({
                success: false,
                message: "This Google account is already linked to another Blinq account.",
            });
        }

        const existingByEmail = await User.findByEmail(googleEmail);
        if (existingByEmail && String(existingByEmail._id) !== String(user._id)) {
            return res.status(409).json({
                success: false,
                message: "This Gmail address belongs to another Blinq account.",
            });
        }

        user.googleId = googleId;
        user.googleEmail = googleEmail;
        await user.save();

        return res.status(200).json({
            success: true,
            message: `Google account (${googleEmail}) connected.`,
            data: profileData(user),
        });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "This Google account is already linked to another Blinq account.",
            });
        }
        next(error);
    }
}

export async function unlinkMyGoogleAccount(req, res, next) {
    try {
        const user = await User.findById(req.user.id).select("+googleId +twoFactorRecoveryCodeHashes");
        if (!user) return res.status(404).json({ success: false, message: "Account was not found." });

        user.set("googleId", undefined);
        user.googleEmail = "";
        await user.save();

        return res.status(200).json({
            success: true,
            message: "Google account disconnected.",
            data: profileData(user),
        });
    } catch (error) {
        next(error);
    }
}
