import bcrypt from "bcryptjs";
import User from "../models/user.model.js";
import { generateAccessToken } from "../utils/generateToken.js";

// SIGN IN
export const signIn = async (req, res, next) => {
    try {
        const { email, password } = req.body;

        if (typeof email !== "string" || !email.trim() || typeof password !== "string" || !password) {
            return res.status(400).json({
                success: false,
                message: "Email and password are required"
            });
        }

        const normalizedEmail = email.toLowerCase().trim();

        const user = await User.findOne({
            email: normalizedEmail
        }).select("+password");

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
