
import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import compression from "compression";
import morgan from "morgan";
import mongoSanitize from "express-mongo-sanitize";

import * as routes from "./routes/index.js";
import instagramIntegrationRoutes from "./routes/instagramIntegration.routes.js";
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
const jsonBodyLimit = process.env.JSON_BODY_LIMIT?.trim() || "4mb";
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

// Lightweight Privacy Policy page (used by Meta OAuth App Review / Live mode check)
app.get("/privacy", (req, res) => {
    res.status(200).type("html").send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Blinq — Privacy Policy</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; max-width: 720px; margin: 40px auto; padding: 0 20px; color: #1e1d1a; line-height: 1.6; }
    h1 { font-size: 28px; margin-bottom: 8px; }
    h2 { font-size: 18px; margin-top: 24px; }
    p { color: #4b463d; }
  </style>
</head>
<body>
  <h1>Blinq Privacy Policy</h1>
  <p>Last updated: December 2026</p>
  <p>Blinq collects only the account information and connected social profile details you explicitly authorize (such as Instagram username, follower count, and recent public posts) to display on your digital profile and generate your Creator Media Kit.</p>
  <h2>How we use your data</h2>
  <p>Your connected social data is used solely inside your Blinq dashboard and public profile. We never sell your personal information to third parties.</p>
  <h2>Disconnecting &amp; Data Deletion</h2>
  <p>You can disconnect your Instagram or Google account at any time from your Blinq dashboard settings, which immediately removes stored tokens and synced profile data.</p>
</body>
</html>`);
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
app.use("/api/v1/activity", routes.siteActivityRoutes);
app.use("/api/v1/admin/site-activity", routes.adminSiteActivityRoutes);
app.use("/api/v1/promotions", routes.promotionRoutes);
app.use("/api/v1/admin/promotions", routes.adminPromotionRoutes);
app.use("/api/v1/admin/campaigns", routes.adminCampaignRoutes);
app.use("/api/v1/integrations/instagram", instagramIntegrationRoutes);


// ERROR HANDLING
app.use(notFound);
app.use(errorHandler);

export default app;
