import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "../models/user.model.js";
import { configuration } from "../config/configuration.js";

export const authenticate = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Authentication required"
            });
        }

        const token = authHeader.slice(7).trim();

        if (!token || token.length > 2048) {
            return res.status(401).json({
                success: false,
                message: "Authentication required"
            });
        }

        const secret = configuration.jwtSecret;
        if (!secret) {
            return res.status(503).json({
                success: false,
                message: "Authentication service is not configured"
            });
        }

        let decoded;

        try {
            decoded = jwt.verify(token, secret, { algorithms: ["HS256"] });
        } catch {
            return res.status(401).json({
                success: false,
                message: "Invalid or expired token"
            });
        }

        if (!decoded?.sub || !mongoose.isValidObjectId(decoded.sub)) {
            return res.status(401).json({
                success: false,
                message: "Invalid or expired token"
            });
        }

        const user = await User.findById(decoded.sub)
            .select("_id role isActive");

        if (!user || !user.isActive) {
            return res.status(401).json({
                success: false,
                message: "User account is inactive or no longer exists"
            });
        }

        req.user = {
            id: user._id.toString(),
            role: user.role
        };

        next();

    } catch (error) {
        next(error);
    }
};
