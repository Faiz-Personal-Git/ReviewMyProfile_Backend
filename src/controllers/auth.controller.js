import bcrypt from "bcryptjs";
import User from "../models/user.model.js";
import { generateAccessToken } from "../utils/generateToken.js";
import { normalizePhoneNumber } from "../utils/contactDataEncryption.js";

// SIGN IN
export const signIn = async (req, res, next) => {
    try {
        const { identifier, email, phone, password } = req.body || {};
        const signInIdentifier = String(identifier ?? email ?? phone ?? "").trim();

        if (!signInIdentifier || typeof password !== "string" || !password) {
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

        const accessToken = generateAccessToken(user);

        res.status(200).json({
            success: true,
            message: "Sign in successful",
            data: {
                user: {
                    id: user._id,
                    name: user.name,
                    email: user.email,
                    role: user.role,
                    accountType: user.accountType,
                    parentBusinessOwnerId: user.parentBusinessOwnerId
                },
                accessToken,
                tokenType: "Bearer",
                expiresIn: process.env.JWT_EXPIRES_IN || "15m"
            }
        });

    } catch (error) {
        next(error);
    }
};

 // SIGN OUT
export const signOut = async (req, res, next) => {
    try {
        res.status(200).json({
            success: true,
            message: "Sign out successful"
        });

    } catch (error) {
        next(error);
    }
};
