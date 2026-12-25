import mongoose from "mongoose";
import DigitalProfile from "../models/digitalProfile.model.js";
import DigitalProfileEvent from "../models/digitalProfileEvent.model.js";
import ProfileBooking from "../models/profileBooking.model.js";
import User from "../models/user.model.js";
import { sendEmail } from "../services/email.service.js";
import { isHoneypotTriggered } from "../middlewares/security.middleware.js";

function escapeHtml(value = "") {
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function isValidDateStr(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return false;
    const [y, m, d] = value.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export async function getPublicBookingAvailability(req, res, next) {
    try {
        const slug = String(req.params.slug || "").toLowerCase().trim();
        const date = String(req.query.date || "").trim();
        if (!slug) {
            return res.status(400).json({ success: false, message: "Profile slug is required." });
        }
        const profile = await DigitalProfile.findOne({ slug, status: "active", publicEnabled: true })
            .select("_id")
            .lean();
        if (!profile) {
            return res.status(404).json({ success: false, message: "This profile is unavailable." });
        }
        const query = {
            profileId: profile._id,
            status: { $in: ["pending", "confirmed"] },
        };
        if (date && isValidDateStr(date)) {
            query.date = date;
        }
        const existing = await ProfileBooking.find(query).select("date slot").lean();
        const booked = existing.map((b) => ({ date: b.date, slot: b.slot }));
        return res.status(200).json({ success: true, data: { booked } });
    } catch (error) {
        next(error);
    }
}

export async function createPublicProfileBooking(req, res, next) {
    try {
        if (isHoneypotTriggered(req.body)) {
            return res.status(201).json({ success: true, message: "Booking request received." });
        }
        const slug = String(req.params.slug || "").toLowerCase().trim();
        const profile = await DigitalProfile.findOne({ slug, status: "active", publicEnabled: true })
            .select("_id userId productSlug slug data")
            .lean();
        if (!profile) {
            return res.status(404).json({ success: false, message: "This profile is unavailable." });
        }

        const visitorName = typeof req.body?.visitorName === "string" ? req.body.visitorName.trim() : "";
        const visitorPhone = typeof req.body?.visitorPhone === "string" ? req.body.visitorPhone.trim() : "";
        const visitorEmail = typeof req.body?.visitorEmail === "string" ? req.body.visitorEmail.trim().toLowerCase() : "";
        const date = typeof req.body?.date === "string" ? req.body.date.trim() : "";
        const slot = typeof req.body?.slot === "string" ? req.body.slot.trim() : "";
        const service = typeof req.body?.service === "string" ? req.body.service.trim() : "";
        const notes = typeof req.body?.notes === "string" ? req.body.notes.trim() : "";
        const rawDuration = Number.parseInt(req.body?.durationMinutes, 10);
        const durationMinutes = Number.isInteger(rawDuration) && rawDuration >= 5 && rawDuration <= 480 ? rawDuration : 30;

        if (!visitorName || visitorName.length < 2) {
            return res.status(400).json({ success: false, message: "Please enter your name." });
        }
        if (!visitorPhone || visitorPhone.replace(/\D/g, "").length < 6) {
            return res.status(400).json({ success: false, message: "Please enter a valid phone number." });
        }
        if (visitorEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(visitorEmail)) {
            return res.status(400).json({ success: false, message: "Please enter a valid email address." });
        }
        if (!isValidDateStr(date)) {
            return res.status(400).json({ success: false, message: "Please select a valid appointment date." });
        }
        if (!slot) {
            return res.status(400).json({ success: false, message: "Please select a time slot." });
        }

        // Prevent duplicate active bookings for the same date+slot
        const conflict = await ProfileBooking.exists({
            profileId: profile._id,
            date,
            slot,
            status: { $in: ["pending", "confirmed"] },
        });
        if (conflict) {
            return res.status(409).json({
                success: false,
                message: "This time slot was just booked. Please pick another slot.",
            });
        }

        const booking = await ProfileBooking.create({
            profileId: profile._id,
            ownerUserId: profile.userId,
            productSlug: profile.productSlug,
            profileSlug: profile.slug,
            visitorName: visitorName.slice(0, 120),
            visitorPhone: visitorPhone.slice(0, 40),
            visitorEmail: visitorEmail.slice(0, 254),
            service: service.slice(0, 160),
            date,
            slot: slot.slice(0, 40),
            durationMinutes,
            notes: notes.slice(0, 1000),
            status: "pending",
        });

        await DigitalProfileEvent.create({
            profileId: profile._id,
            userId: profile.userId,
            eventType: "cta_click",
            eventKey: `booking:${date} ${slot}`.slice(0, 160),
        }).catch(() => {});

        // Non-blocking owner notification email (if Resend is configured)
        User.findById(profile.userId)
            .select("name email")
            .lean()
            .then((owner) => {
                if (!owner?.email) return;
                const subject = `New booking request: ${visitorName} (${date} at ${slot})`;
                const html = `
                    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e7e1d6;border-radius:14px;background:#fffdf8;color:#1e1d1a;">
                        <h2 style="margin:0 0 8px;font-size:20px;">New appointment request</h2>
                        <p style="margin:0 0 18px;color:#6b6559;font-size:14px;">Someone booked a slot through your Blinq profile (<strong>/${escapeHtml(profile.slug)}</strong>).</p>
                        <table style="width:100%;border-collapse:collapse;font-size:14px;">
                            <tr><td style="padding:6px 0;color:#6b6559;">Name</td><td style="padding:6px 0;font-weight:600;">${escapeHtml(visitorName)}</td></tr>
                            <tr><td style="padding:6px 0;color:#6b6559;">Phone</td><td style="padding:6px 0;font-weight:600;">${escapeHtml(visitorPhone)}</td></tr>
                            ${visitorEmail ? `<tr><td style="padding:6px 0;color:#6b6559;">Email</td><td style="padding:6px 0;">${escapeHtml(visitorEmail)}</td></tr>` : ""}
                            ${service ? `<tr><td style="padding:6px 0;color:#6b6559;">Service</td><td style="padding:6px 0;">${escapeHtml(service)}</td></tr>` : ""}
                            <tr><td style="padding:6px 0;color:#6b6559;">Date & Time</td><td style="padding:6px 0;font-weight:600;">${escapeHtml(date)} at ${escapeHtml(slot)} (${durationMinutes} min)</td></tr>
                            ${notes ? `<tr><td style="padding:6px 0;color:#6b6559;vertical-align:top;">Notes</td><td style="padding:6px 0;">${escapeHtml(notes)}</td></tr>` : ""}
                        </table>
                    </div>
                `;
                return sendEmail({
                    to: owner.email,
                    subject,
                    html,
                    replyTo: visitorEmail || undefined,
                });
            })
            .catch(() => {});

        return res.status(201).json({
            success: true,
            message: "Appointment requested successfully.",
            data: {
                booking: {
                    _id: booking._id,
                    visitorName: booking.visitorName,
                    date: booking.date,
                    slot: booking.slot,
                    service: booking.service,
                    durationMinutes: booking.durationMinutes,
                    status: booking.status,
                },
            },
        });
    } catch (error) {
        next(error);
    }
}

export async function listProfileBookings(req, res, next) {
    try {
        const productSlug = String(req.params.productSlug || "");
        if (!["creator-profile", "professional-profile", "business-profile"].includes(productSlug)) {
            return res.status(400).json({ success: false, message: "Invalid profile type." });
        }
        const statusFilter = ["pending", "confirmed", "cancelled", "completed"].includes(req.query.status)
            ? req.query.status
            : null;
        const query = {
            ownerUserId: req.user.id,
            productSlug,
            ...(statusFilter ? { status: statusFilter } : {}),
        };
        const bookings = await ProfileBooking.find(query)
            .sort({ date: 1, createdAt: -1 })
            .limit(200)
            .lean();
        return res.status(200).json({ success: true, data: { bookings } });
    } catch (error) {
        next(error);
    }
}

export async function updateProfileBookingStatus(req, res, next) {
    try {
        const { bookingId } = req.params;
        const status = String(req.body?.status || "");
        if (!mongoose.isValidObjectId(bookingId)) {
            return res.status(400).json({ success: false, message: "Invalid booking ID." });
        }
        if (!["pending", "confirmed", "cancelled", "completed"].includes(status)) {
            return res.status(400).json({ success: false, message: "Invalid booking status." });
        }
        const booking = await ProfileBooking.findOneAndUpdate(
            { _id: bookingId, ownerUserId: req.user.id },
            { $set: { status } },
            { new: true }
        ).lean();
        if (!booking) {
            return res.status(404).json({ success: false, message: "Booking not found." });
        }
        return res.status(200).json({ success: true, data: { booking } });
    } catch (error) {
        next(error);
    }
}

export async function deleteProfileBooking(req, res, next) {
    try {
        const { bookingId } = req.params;
        if (!mongoose.isValidObjectId(bookingId)) {
            return res.status(400).json({ success: false, message: "Invalid booking ID." });
        }
        const deleted = await ProfileBooking.findOneAndDelete({
            _id: bookingId,
            ownerUserId: req.user.id,
        }).lean();
        if (!deleted) {
            return res.status(404).json({ success: false, message: "Booking not found." });
        }
        return res.status(200).json({ success: true, message: "Booking deleted." });
    } catch (error) {
        next(error);
    }
}
