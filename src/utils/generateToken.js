import jwt from "jsonwebtoken";
import { configuration } from "../config/configuration.js";

export const generateAccessToken = (user) => {
    const secret = configuration.jwtSecret;
    if (!secret) {
        throw new Error("JWT_SECRET must be configured before issuing tokens.");
    }
    return jwt.sign(
        {
            sub: user._id.toString(),
            role: user.role
        },
        secret,
        {
            algorithm: "HS256",
            expiresIn: process.env.JWT_EXPIRES_IN || "15m"
        }
    );
};
