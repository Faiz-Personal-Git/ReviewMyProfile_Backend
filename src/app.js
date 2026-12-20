
import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import compression from "compression";
import morgan from "morgan";
import rateLimit from "express-rate-limit";
import mongoSanitize from "express-mongo-sanitize";

import * as routes from "./routes/index.js";
import { errorHandler, notFound } from "./middlewares/error.middleware.js";
import { configuration } from "./config/configuration.js";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const uploadRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../uploads");


// TRUST PROXY
if (configuration.node_env === "production") {
    app.set("trust proxy", 1);
}


// SECURITY MIDDLEWARE
app.use(helmet());

const allowedClientOrigins = String(configuration.clientUrl || "").split(",").map((value) => {
    try { return new URL(value.trim()).origin; } catch { return ""; }
}).filter(Boolean);

app.use(cors({
    origin: allowedClientOrigins,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization"]
}));


// REQUEST PARSERS
app.use(express.json({
    limit: "10mb",
    verify: (req, res, buffer) => {
        if (req.originalUrl === "/api/v1/payments/razorpay/webhook") {
            req.rawBody = Buffer.from(buffer);
        }
    }
}));
app.use(express.urlencoded({
    extended: true,
    limit: "10mb"
}));

app.use(cookieParser());
app.use("/uploads", (req, res, next) => {
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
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


// DATA SANITIZATION
app.use(mongoSanitize());


// COMPRESSION
app.use(compression());


// REQUEST LOGGER
if (configuration.node_env !== "test") {
    app.use(morgan("combined"));
}


// GLOBAL RATE LIMITER
const configuredRateLimit = Number(process.env.API_RATE_LIMIT_MAX);
const globalRateLimit = Number.isInteger(configuredRateLimit) && configuredRateLimit > 0
    ? configuredRateLimit
    : configuration.node_env === "production" ? 1000 : 5000;

const globalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: globalRateLimit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many requests. Please try again later."
    }
});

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
app.use("/api/v1/coupons", routes.couponRoutes);


// ERROR HANDLING
app.use(notFound);
app.use(errorHandler);

export default app;
