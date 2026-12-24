
import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import compression from "compression";
import morgan from "morgan";
import mongoSanitize from "express-mongo-sanitize";

import * as routes from "./routes/index.js";
import { errorHandler, notFound } from "./middlewares/error.middleware.js";
import { globalLimiter } from "./middlewares/rateLimit.middleware.js";
import { blockSuspiciousProbes, preventParameterPollution } from "./middlewares/security.middleware.js";
import { configuration } from "./config/configuration.js";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const uploadRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../uploads");
const ATTACHMENT_UPLOAD_EXT = /\.(?:doc|docx|xls|xlsx|ppt|pptx)$/i;

app.disable("x-powered-by");

// TRUST PROXY
if (configuration.node_env === "production") {
    app.set("trust proxy", 1);
}

// Block obvious exploit probes, null bytes, and path traversal before routing.
app.use(blockSuspiciousProbes);

// SECURITY MIDDLEWARE
app.use(helmet({
    contentSecurityPolicy: {
        useDefaults: false,
        directives: {
            defaultSrc: ["'none'"],
            frameAncestors: ["'none'"],
            baseUri: ["'none'"],
            formAction: ["'self'"]
        }
    },
    crossOriginResourcePolicy: { policy: "same-site" },
    referrerPolicy: { policy: "no-referrer" },
    hsts: configuration.node_env === "production"
        ? { maxAge: 31536000, includeSubDomains: true, preload: true }
        : false
}));

const allowedClientOrigins = String(configuration.clientUrl || "").split(",").map((value) => {
    try { return new URL(value.trim()).origin; } catch { return ""; }
}).filter(Boolean);

if (configuration.node_env === "production" && allowedClientOrigins.length === 0) {
    console.warn("WARNING: CLIENT_URL is not configured. Cross-origin browser requests will be blocked.");
}

app.use(cors({
    origin: allowedClientOrigins,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization"],
    maxAge: 600
}));


// REQUEST PARSERS (tightened payload limit to reduce DoS risk)
const jsonBodyLimit = process.env.JSON_BODY_LIMIT?.trim() || "512kb";
app.use(express.json({
    limit: jsonBodyLimit,
    verify: (req, res, buffer) => {
        if (req.originalUrl.split("?")[0] === "/api/v1/payments/razorpay/webhook") {
            req.rawBody = Buffer.from(buffer);
        }
    }
}));
app.use(express.urlencoded({
    extended: true,
    limit: "100kb",
    parameterLimit: 100
}));

app.use(cookieParser(configuration.cookieSecret || undefined));
app.use("/uploads", (req, res, next) => {
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    if (ATTACHMENT_UPLOAD_EXT.test(req.path)) {
        res.setHeader("Content-Disposition", "attachment");
    }
    next();
}, express.static(uploadRoot, { dotfiles: "deny", index: false, maxAge: "1d" }));

// Express 5 compatibility for express-mongo-sanitize
app.use((req, res, next) => {
    Object.defineProperty(req, "query", {
        value: { ...req.query },
        writable: true,
        configurable: true,
        enumerable: true
    });

    next();
});


// DATA SANITIZATION & PARAMETER POLLUTION PROTECTION
app.use(mongoSanitize());
app.use(preventParameterPollution);


// COMPRESSION
app.use(compression());


// REQUEST LOGGER
if (configuration.node_env !== "test") {
    app.use(morgan("combined"));
}


// GLOBAL RATE LIMITER
app.use("/api", globalLimiter);


// HEALTH CHECK
app.get("/health", (req, res) => {
    res.status(200).json({
        success: true,
        message: "API is running",
        environment: configuration.node_env
    });
});


// API ROUTES
app.use("/api/v1/users", routes.userRoutes);
app.use("/api/v1/auth", routes.authRoutes);
app.use("/api/v1/businesses", routes.businessRoutes);
app.use("/api/v1/catalog", routes.catalogRoutes);
app.use("/api/v1/payments", routes.paymentRoutes);
app.use("/api/v1/google-review", routes.googleReviewDashboardRoutes);
app.use("/api/v1/social-media", routes.socialMediaRoutes);
app.use("/api/v1/safety-tags", routes.safetyTagRoutes);
app.use("/api/v1/profile-cards", routes.digitalProfileRoutes);
app.use("/api/v1/public", routes.publicReviewRoutes);
app.use("/api/v1/public/blogs", routes.blogRoutes);
app.use("/api/v1/admin/orders", routes.adminOrderRoutes);
app.use("/api/v1/admin/contact-data", routes.adminContactDataRoutes);
app.use("/api/v1/admin/products", routes.adminProductRoutes);
app.use("/api/v1/admin/blogs", routes.adminBlogRoutes);
app.use("/api/v1/admin/dashboard", routes.adminDashboardRoutes);
app.use("/api/v1/newsletter", routes.newsletterRoutes);
app.use("/api/v1/contact", routes.contactRoutes);
app.use("/api/v1/admin/leads", routes.adminLeadRoutes);
app.use("/api/v1/admin/coupons", routes.adminCouponRoutes);
app.use("/api/v1/admin/users", routes.adminUserRoutes);
app.use("/api/v1/coupons", routes.couponRoutes);
app.use("/api/v1/notifications", routes.notificationRoutes);
app.use("/api/v1/chat", routes.chatRoutes);


// ERROR HANDLING
app.use(notFound);
app.use(errorHandler);

export default app;
