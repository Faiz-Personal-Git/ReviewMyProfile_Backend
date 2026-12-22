
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import User from "../models/user.model.js";
import PurchaseIntent from "../models/purchaseIntent.model.js";
import { createHash } from "node:crypto";
import { normalizePhoneNumber } from "../utils/contactDataEncryption.js";

// CREATE USER
export const createUser = async (req, res, next) => {
    try {
        const { name, email, phone, phoneCountryCode = "+91", password, purchaseToken, acceptedPolicies } = req.body;

        if (acceptedPolicies !== true) {
            return res.status(400).json({ success: false, message: "Accept the Privacy Policy and Terms & Conditions to create your account." });
        }

        if (typeof name !== "string" || !name.trim() || name.trim().length > 120 || typeof email !== "string" || !email.trim() || email.trim().length > 254 || typeof phone !== "string" || !phone.trim() || !password) {
            return res.status(400).json({
                success: false,
                message: "Name, email, phone number and password are required"
            });
        }

        if (typeof password !== "string" || password.length < 8 || password.length > 128) {
            return res.status(400).json({
                success: false,
                message: "Password must be between 8 and 128 characters"
            });
        }

        const normalizedEmail = email.toLowerCase().trim();
        const nationalPhone = String(phone || "").replace(/\D/g, "");
        const normalizedCountryCode = `+${String(phoneCountryCode || "").replace(/\D/g, "")}`;
        const normalizedPhone = normalizePhoneNumber(`${normalizedCountryCode}${nationalPhone}`);

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
            return res.status(400).json({ success: false, message: "Enter a valid email address." });
        }
        if (!/^\+\d{1,4}$/.test(normalizedCountryCode) || !/^\+\d{7,15}$/.test(normalizedPhone)) {
            return res.status(400).json({ success: false, message: "Enter a valid phone number with 7 to 15 digits." });
        }

        let purchaseIntent = null;
        if (purchaseToken !== undefined) {
            if (typeof purchaseToken !== "string" || purchaseToken.length < 32 || purchaseToken.length > 100) {
                return res.status(400).json({ success: false, message: "Purchase session is invalid or expired." });
            }
            const tokenHash = createHash("sha256").update(purchaseToken).digest("hex");
            purchaseIntent = await PurchaseIntent.findOne({ tokenHash, status: "pending", userId: null, expiresAt: { $gt: new Date() } }).select("_id");
            if (!purchaseIntent) return res.status(404).json({ success: false, message: "Purchase session is invalid, expired, or already used." });
        }

        const existingUser = await User.findByEmail(normalizedEmail);

        if (existingUser) {
            return res.status(409).json({
                success: false,
                message: "Email already registered"
            });
        }

        if (await User.existsByPhone(normalizedPhone)) {
            return res.status(409).json({ success: false, message: "Phone number already registered" });
        }

        const hashedPassword = await bcrypt.hash(password, 12);

        const user = await User.create({
            name: name.trim(),
            email: normalizedEmail,
            phone: nationalPhone,
            phoneCountryCode: normalizedCountryCode,
            password: hashedPassword,
            legalConsentAcceptedAt: new Date()
        });

        if (purchaseIntent) {
            const claimed = await PurchaseIntent.updateOne(
                { _id: purchaseIntent._id, status: "pending", userId: null, expiresAt: { $gt: new Date() } },
                { $set: { userId: user._id } }
            );
            if (claimed.modifiedCount !== 1) {
                await User.deleteOne({ _id: user._id });
                return res.status(409).json({ success: false, message: "This purchase session was claimed by another account. Start again from the package page." });
            }
        }

        res.status(201).json({
            success: true,
            message: "User created successfully",
            data: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role,
                createdAt: user.createdAt
            }
        });

    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "Email or phone number already registered"
            });
        }

        next(error);
    }
};

// GET ALL USERS (ADMIN ONLY)
export const getUsers = async (req, res, next) => {
    try {
        const users = await User.find()
            .select("-password")
            .sort({ createdAt: -1 });

        res.status(200).json({
            success: true,
            count: users.length,
            data: users
        });

    } catch (error) {
        next(error);
    }
};

// GET USER BY ID
export const getUserById = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid user ID"
            });
        }

        if (req.user.role !== "admin" && req.user.id !== id) {
            return res.status(403).json({
                success: false,
                message: "You are not authorized to access this user"
            });
        }

        const user = await User.findById(id).select("-password");

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        res.status(200).json({
            success: true,
            data: user
        });

    } catch (error) {
        next(error);
    }
};

// UPDATE USER
export const updateUser = async (req, res, next) => {
    try {
        const { id } = req.params;
        const { name, email } = req.body;

        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid user ID"
            });
        }

        if (req.user.role !== "admin" && req.user.id !== id) {
            return res.status(403).json({
                success: false,
                message: "You are not authorized to update this user"
            });
        }

        if (name === undefined && email === undefined) {
            return res.status(400).json({
                success: false,
                message: "At least one field is required for update"
            });
        }

        const user = await User.findById(id);

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        if (name !== undefined) {
            if (typeof name !== "string" || !name.trim() || name.trim().length > 120) {
                return res.status(400).json({
                    success: false,
                    message: "Name must be between 1 and 120 characters"
                });
            }

            user.name = name.trim();
        }

        if (email !== undefined) {
            if (typeof email !== "string" || !email.trim()) {
                return res.status(400).json({
                    success: false,
                    message: "Valid email is required"
                });
            }

            const normalizedEmail = email.toLowerCase().trim();
            if (normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
                return res.status(400).json({
                    success: false,
                    message: "Enter a valid email address."
                });
            }

            const existingUser = await User.findByEmail(normalizedEmail);

            if (existingUser && String(existingUser._id) !== String(id)) {
                return res.status(409).json({
                    success: false,
                    message: "Email already registered"
                });
            }

            user.email = normalizedEmail;
        }

        await user.save();

        res.status(200).json({
            success: true,
            message: "User updated successfully",
            data: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role,
                isActive: user.isActive,
                updatedAt: user.updatedAt
            }
        });

    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "Email or phone number already registered"
            });
        }

        next(error);
    }
};

// SOFT DELETE USER (ADMIN ONLY)
export const deleteUser = async (req, res, next) => {
    try {
        const { id } = req.params;

        if (!mongoose.isValidObjectId(id)) {
            return res.status(400).json({
                success: false,
                message: "Invalid user ID"
            });
        }

        const user = await User.findByIdAndUpdate(
            id,
            { isActive: false },
            {
                new: true,
                runValidators: true
            }
        );

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        res.status(200).json({
            success: true,
            message: "User deactivated successfully"
        });

    } catch (error) {
        next(error);
    }
};
