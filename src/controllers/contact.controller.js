import ContactLead from "../models/contactLead.model.js";
import { isHoneypotTriggered } from "../middlewares/security.middleware.js";
import { sendEmail } from "../services/email.service.js";
import { verifyTurnstileToken } from "../services/turnstile.service.js";

const adminEmail = process.env.SUPERADMIN_CONTACT_EMAIL?.trim() || "fa730088@gmail.com";

function escapeHtml(value) {
    return String(value || "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

export async function submitContactLead(req, res, next) {
    try {
        if (isHoneypotTriggered(req.body)) {
            return res.status(201).json({ success: true, message: "Thanks for contacting Blinq. We’ll get back to you soon." });
        }
        const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
        const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
        const phone = typeof req.body?.phone === "string" ? req.body.phone.replace(/\D/g, "") : "";
        const phoneCountryCode = `+${String(req.body?.phoneCountryCode || "+91").replace(/\D/g, "")}`;
        const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";

        if (!name || name.length > 120) return res.status(400).json({ success: false, message: "Enter your name (up to 120 characters)." });
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return res.status(400).json({ success: false, message: "Enter a valid email address." });
        if (!/^\d{4,15}$/.test(phone) || !/^\+\d{1,4}$/.test(phoneCountryCode)) return res.status(400).json({ success: false, message: "Enter a valid phone number and country code." });
        if (!message || message.length > 3000) return res.status(400).json({ success: false, message: "Enter a message (up to 3,000 characters)." });

        const captcha = await verifyTurnstileToken(req.body?.turnstileToken, req.ip);
        if (!captcha.configured) return res.status(503).json({ success: false, message: "Human verification is not configured on this server." });
        if (captcha.unavailable) return res.status(503).json({ success: false, message: "Human verification is temporarily unavailable. Please try again." });
        if (!captcha.success) return res.status(400).json({ success: false, message: "Please complete the human verification check and try again." });

        const lead = await ContactLead.create({ name, email, phone, phoneCountryCode, message });
        const escapedName = escapeHtml(name);
        const escapedEmail = escapeHtml(email);
        const escapedPhone = escapeHtml(`${phoneCountryCode} ${phone}`);
        const escapedMessage = escapeHtml(message).replace(/\r?\n/g, "<br>");
        try {
            await sendEmail({
                to: adminEmail,
                replyTo: email,
                subject: `New contact enquiry from ${name.slice(0, 80)}`,
                text: `New Contact Us enquiry\n\nName: ${name}\nEmail: ${email}\nPhone: ${phoneCountryCode} ${phone}\n\nMessage:\n${message}`,
                html: `<div style="font-family:Arial,sans-serif;color:#20352b;line-height:1.6"><h2>New Contact Us enquiry</h2><p><strong>Name:</strong> ${escapedName}</p><p><strong>Email:</strong> ${escapedEmail}</p><p><strong>Phone:</strong> ${escapedPhone}</p><p><strong>Message:</strong><br>${escapedMessage}</p></div>`,
            });
            lead.notificationStatus = "sent";
            lead.emailSentAt = new Date();
        } catch (emailError) {
            lead.notificationStatus = "failed";
            lead.notificationError = String(emailError.message || "Email delivery failed.").slice(0, 500);
            console.error("Contact enquiry email could not be sent:", emailError.message);
        }
        await lead.save();
        return res.status(201).json({ success: true, message: "Thanks for contacting Blinq. We’ll get back to you soon." });
    } catch (error) { return next(error); }
}

export async function listAdminContactLeads(req, res, next) {
    try {
        const page = Math.max(1, Math.min(10000, Number.parseInt(req.query.page, 10) || 1));
        const limit = 25;
        const [leads, total] = await Promise.all([
            ContactLead.find({}).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit),
            ContactLead.countDocuments(),
        ]);
        return res.json({ success: true, data: { leads: leads.map((lead) => lead.toJSON()), total, page, pages: Math.max(1, Math.ceil(total / limit)) } });
    } catch (error) { return next(error); }
}
