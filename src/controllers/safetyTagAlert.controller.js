import mongoose from "mongoose";
import SafetyTag from "../models/safetyTag.model.js";
import SafetyTagAlert from "../models/safetyTagAlert.model.js";
import User from "../models/user.model.js";
import { sendEmail } from "../services/email.service.js";
import { isHoneypotTriggered } from "../middlewares/security.middleware.js";

const TYPE_LABELS = {
    family: "Family Safety Tag",
    pet: "Pet Safety Tag",
    vehicle: "Vehicle Safety Tag",
    luggage: "Luggage Safety Tag",
};

function escapeHtml(value = "") {
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function getApproxIpLocation(req) {
    const city = String(req.headers["cf-ipcity"] || req.headers["x-vercel-ip-city"] || "").trim();
    const country = String(req.headers["cf-ipcountry"] || req.headers["x-vercel-ip-country"] || "").trim();
    return [city, country].filter(Boolean).join(", ");
}

export async function createPublicSafetyTagAlert(req, res, next) {
    try {
        if (isHoneypotTriggered(req.body)) {
            return res.status(201).json({ success: true, message: "Alert sent to owner." });
        }

        const publicCode = String(req.params.publicCode || "").toLowerCase().trim();
        const isLegacyCode = /^[a-f\d]{16}$/.test(publicCode);
        const tag = await SafetyTag.findOne({
            status: "active",
            ...(isLegacyCode
                ? { publicCode }
                : { tagType: { $in: ["family", "pet", "vehicle", "luggage"] }, slug: publicCode }),
        }).lean();

        if (!tag) {
            return res.status(404).json({ success: false, message: "Safety tag not found." });
        }

        const alertType = req.body?.alertType === "location_ping" ? "location_ping" : "relay_message";
        const senderName = String(req.body?.senderName || "").trim().slice(0, 120);
        const senderPhone = String(req.body?.senderPhone || "").trim().slice(0, 40);
        const message = String(req.body?.message || "").trim().slice(0, 1000);

        const latRaw = req.body?.latitude;
        const lngRaw = req.body?.longitude;
        const latitude = typeof latRaw === "number" && Number.isFinite(latRaw) && latRaw >= -90 && latRaw <= 90 ? latRaw : null;
        const longitude = typeof lngRaw === "number" && Number.isFinite(lngRaw) && lngRaw >= -180 && lngRaw <= 180 ? lngRaw : null;
        const ipLoc = getApproxIpLocation(req);
        const approxLocation =
            latitude !== null && longitude !== null
                ? `GPS: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}${ipLoc ? ` (${ipLoc})` : ""}`
                : ipLoc || "Location unavailable";

        if (alertType === "relay_message" && !message && !senderPhone) {
            return res.status(400).json({
                success: false,
                message: "Enter a message or your phone number so the owner can reach you.",
            });
        }

        const alert = await SafetyTagAlert.create({
            tagId: tag._id,
            ownerUserId: tag.userId,
            productSlug: tag.productSlug,
            tagType: tag.tagType,
            alertType,
            senderName,
            senderPhone,
            message:
                message ||
                (alertType === "location_ping"
                    ? "Someone shared their location while scanning your tag."
                    : "Callback requested via Blinq Safety Relay."),
            approxLocation,
            latitude,
            longitude,
        });

        // Non-blocking email alert to owner
        const mapsUrl =
            latitude !== null && longitude !== null
                ? `https://www.google.com/maps?q=${latitude},${longitude}`
                : "";
        const label = TYPE_LABELS[tag.tagType] || "Safety Tag";

        User.findById(tag.userId)
            .select("name email")
            .lean()
            .then((owner) => {
                if (!owner?.email) return;
                const subject =
                    alertType === "location_ping"
                        ? `Location Ping on your ${label}`
                        : `New Relay Alert on your ${label}`;
                const html = `
                    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #f0dfd1;border-radius:14px;background:#fffdf8;color:#1e1d1a;">
                        <h2 style="margin:0 0 8px;font-size:20px;">${escapeHtml(subject)}</h2>
                        <p style="margin:0 0 16px;color:#6b6559;font-size:14px;">Your real phone number stayed hidden. Here are the details sent by the finder/helper:</p>
                        <table style="width:100%;border-collapse:collapse;font-size:14px;">
                            ${senderName ? `<tr><td style="padding:6px 0;color:#6b6559;">Name</td><td style="padding:6px 0;font-weight:600;">${escapeHtml(senderName)}</td></tr>` : ""}
                            ${senderPhone ? `<tr><td style="padding:6px 0;color:#6b6559;">Callback #</td><td style="padding:6px 0;font-weight:600;">${escapeHtml(senderPhone)}</td></tr>` : ""}
                            <tr><td style="padding:6px 0;color:#6b6559;">Message</td><td style="padding:6px 0;">${escapeHtml(alert.message)}</td></tr>
                            <tr><td style="padding:6px 0;color:#6b6559;">Location</td><td style="padding:6px 0;">${escapeHtml(approxLocation)}</td></tr>
                        </table>
                        ${mapsUrl ? `<p style="margin:16px 0 0;"><a href="${mapsUrl}" style="display:inline-block;padding:10px 16px;border-radius:999px;background:#1e1d1a;color:#fffdf8;text-decoration:none;font-weight:600;font-size:13px;">Open in Google Maps</a></p>` : ""}
                    </div>
                `;
                return sendEmail({ to: owner.email, subject, html });
            })
            .catch(() => {});

        return res.status(201).json({
            success: true,
            message:
                alertType === "location_ping"
                    ? "Location shared with the owner securely."
                    : "Message sent to the owner privately.",
            data: { alertId: alert._id },
        });
    } catch (error) {
        next(error);
    }
}

export async function listSafetyTagAlerts(req, res, next) {
    try {
        const tagType = String(req.params.tagType || "").toLowerCase();
        if (!["family", "pet", "vehicle", "luggage"].includes(tagType)) {
            return res.status(400).json({ success: false, message: "Invalid safety tag type." });
        }
        const alerts = await SafetyTagAlert.find({ ownerUserId: req.user.id, tagType })
            .sort({ createdAt: -1 })
            .limit(100)
            .lean();
        return res.status(200).json({ success: true, data: { alerts } });
    } catch (error) {
        next(error);
    }
}

export async function markSafetyTagAlertRead(req, res, next) {
    try {
        const { alertId } = req.params;
        if (!mongoose.isValidObjectId(alertId)) {
            return res.status(400).json({ success: false, message: "Invalid alert ID." });
        }
        const alert = await SafetyTagAlert.findOneAndUpdate(
            { _id: alertId, ownerUserId: req.user.id },
            { $set: { isRead: true } },
            { new: true }
        ).lean();
        if (!alert) return res.status(404).json({ success: false, message: "Alert not found." });
        return res.status(200).json({ success: true, data: { alert } });
    } catch (error) {
        next(error);
    }
}

export async function deleteSafetyTagAlert(req, res, next) {
    try {
        const { alertId } = req.params;
        if (!mongoose.isValidObjectId(alertId)) {
            return res.status(400).json({ success: false, message: "Invalid alert ID." });
        }
        const deleted = await SafetyTagAlert.findOneAndDelete({
            _id: alertId,
            ownerUserId: req.user.id,
        }).lean();
        if (!deleted) return res.status(404).json({ success: false, message: "Alert not found." });
        return res.status(200).json({ success: true, message: "Alert deleted." });
    } catch (error) {
        next(error);
    }
}
