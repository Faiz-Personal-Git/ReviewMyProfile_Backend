import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import User from "../models/user.model.js";
import { normalizePhoneNumber } from "../utils/contactDataEncryption.js";

const profileDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../uploads/profiles");

function profileData(user) {
    return { id: user._id, name: user.name, email: user.email, phone: user.phone || "", profilePhoto: user.profilePhoto || "", role: user.role, accountType: user.accountType, parentBusinessOwnerId: user.parentBusinessOwnerId, updatedAt: user.updatedAt };
}

async function removeStoredPhoto(photoPath) {
    if (typeof photoPath !== "string" || !photoPath.startsWith("/uploads/profiles/")) return;
    const filename = path.basename(photoPath);
    if (!filename || filename === "." || filename === "..") return;
    await unlink(path.join(profileDirectory, filename)).catch(() => {});
}

export async function getMyProfile(req, res, next) {
    try {
        const user = await User.findById(req.user.id).select("name email phone profilePhoto role accountType parentBusinessOwnerId updatedAt");
        if (!user) return res.status(404).json({ success: false, message: "Account was not found." });
        return res.status(200).json({ success: true, data: profileData(user) });
    } catch (error) {
        next(error);
    }
}

export async function updateMyProfile(req, res, next) {
    try {
        const { name, email, phone, profilePhoto } = req.body || {};
        if (name === undefined && email === undefined && phone === undefined && profilePhoto === undefined) {
            return res.status(400).json({ success: false, message: "Update at least one profile field." });
        }

        const user = await User.findById(req.user.id);
        if (!user) return res.status(404).json({ success: false, message: "Account was not found." });
        if (name !== undefined) {
            if (typeof name !== "string" || !name.trim()) return res.status(400).json({ success: false, message: "Name cannot be empty." });
            user.name = name.trim();
        }
        if (email !== undefined) {
            if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
                return res.status(400).json({ success: false, message: "Enter a valid email address." });
            }
            const normalizedEmail = email.trim().toLowerCase();
            const existingUser = await User.findByEmail(normalizedEmail);
            if (existingUser && String(existingUser._id) !== String(user._id)) {
                return res.status(409).json({ success: false, message: "That email address is already registered." });
            }
            user.email = normalizedEmail;
        }
        if (phone !== undefined) {
            if (typeof phone !== "string" || phone.trim().length > 30) return res.status(400).json({ success: false, message: "Phone number must be 30 characters or fewer." });
            const normalizedPhone = normalizePhoneNumber(phone);
            if (normalizedPhone && !/^\+?\d{7,15}$/.test(normalizedPhone)) return res.status(400).json({ success: false, message: "Enter a valid phone number with 7 to 15 digits." });
            if (normalizedPhone && await User.existsByPhone(normalizedPhone, { excludeUserId: user._id })) return res.status(409).json({ success: false, message: "That phone number is already registered." });
            user.phone = phone.trim();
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
        if (typeof currentPassword !== "string" || !currentPassword || typeof newPassword !== "string" || !newPassword) {
            return res.status(400).json({ success: false, message: "Enter your current password and a new password." });
        }
        if (newPassword.length < 8) return res.status(400).json({ success: false, message: "New password must be at least 8 characters." });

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
