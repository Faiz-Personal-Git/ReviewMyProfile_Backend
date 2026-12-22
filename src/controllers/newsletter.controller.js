import mongoose from "mongoose";
import NewsletterSubscriber from "../models/newsletterSubscriber.model.js";
import { configuration } from "../config/configuration.js";
import { isHoneypotTriggered } from "../middlewares/security.middleware.js";
import { sendEmail } from "../services/email.service.js";

function inputError(message) { return Object.assign(new Error(message), { statusCode: 400 }); }

function cleanNewsletterHtml(value, assetOrigin) {
    return String(value || "")
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(/<(script|style|iframe|object|embed|form|svg|math)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
        .replace(/<(script|style|iframe|object|embed|form|svg|math)\b[^>]*\/?\s*>/gi, "")
        .replace(/<\/?([a-z][a-z0-9]*)\b([^>]*)>/gi, (tag, name, rawAttributes) => {
            const tagName = name.toLowerCase();
            const allowedTags = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "pre", "code", "strong", "b", "em", "i", "u", "s", "del", "br", "hr", "a", "img", "table", "thead", "tbody", "tr", "th", "td"]);
            if (!allowedTags.has(tagName)) return "";
            if (tag.startsWith("</")) return `</${tagName}>`;
            const attrs = [];
            if (tagName === "a") {
                const href = rawAttributes.match(/\bhref\s*=\s*(["'])(.*?)\1/i)?.[2]?.trim() || "";
                if (/^(https?:\/\/|mailto:|tel:)/i.test(href)) attrs.push(`href="${href.replace(/[&"<>]/g, "")}"`);
            }
            if (tagName === "img") {
                let src = rawAttributes.match(/\bsrc\s*=\s*(["'])(.*?)\1/i)?.[2]?.trim() || "";
                const alt = rawAttributes.match(/\balt\s*=\s*(["'])(.*?)\1/i)?.[2]?.trim() || "";
                if (/^\/uploads\/blogs\/[a-f\d]{32}\.webp$/i.test(src)) src = `${assetOrigin}${src}`;
                if (!/^https:\/\//i.test(src)) return "";
                attrs.push(`src="${src.replace(/[&"<>]/g, "")}"`, `alt="${alt.replace(/[&"<>]/g, "").slice(0, 200)}"`);
            }
            if (["p", "h1", "h2", "h3", "h4", "h5", "h6"].includes(tagName)) {
                const align = rawAttributes.match(/text-align\s*:\s*(left|center|right|justify)/i)?.[1]?.toLowerCase();
                if (align) attrs.push(`style="text-align:${align}"`);
            }
            return `<${tagName}${attrs.length ? ` ${attrs.join(" ")}` : ""}>`;
        });
}

export async function subscribeToNewsletter(req, res, next) {
    try {
        if (isHoneypotTriggered(req.body)) {
            return res.status(201).json({ success: true, message: "You’re subscribed. Watch your inbox for Blinq updates." });
        }
        const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
        if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ success: false, message: "Enter a valid email address." });
        await NewsletterSubscriber.findOneAndUpdate(
            { email },
            { $set: { isSubscribed: true, source: "home-page" }, $setOnInsert: { email } },
            { upsert: true, new: true, setDefaultsOnInsert: true }
        );
        return res.status(201).json({ success: true, message: "You’re subscribed. Watch your inbox for Blinq updates." });
    } catch (error) {
        if (error.code === 11000) return res.status(200).json({ success: true, message: "This email is already subscribed." });
        return next(error);
    }
}

export async function listNewsletterSubscribers(req, res, next) {
    try {
        const subscribers = await NewsletterSubscriber.find({ isSubscribed: true })
            .select("email createdAt lastSentAt")
            .sort({ createdAt: -1 })
            .limit(10000)
            .lean();
        return res.json({ success: true, data: subscribers });
    } catch (error) { return next(error); }
}

export async function unsubscribeFromNewsletter(req, res, next) {
    try {
        const token = typeof req.params.token === "string" ? req.params.token.trim() : "";
        if (!/^[a-f\d]{32,128}$/i.test(token)) {
            return res.status(200).type("html").send("<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><title>Subscription updated · Blinq</title><body style=\"font:16px Arial,sans-serif;padding:48px;color:#20352b\"><h1>Subscription updated</h1><p>This email is already unsubscribed or the link has expired.</p></body></html>");
        }
        if (req.method === "GET") {
            const exists = await NewsletterSubscriber.exists({ unsubscribeToken: token, isSubscribed: true });
            if (!exists) return res.status(200).type("html").send("<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><title>Subscription updated · Blinq</title><body style=\"font:16px Arial,sans-serif;padding:48px;color:#20352b\"><h1>Subscription updated</h1><p>This email is already unsubscribed or the link has expired.</p></body></html>");
            return res.status(200).type("html").send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribe · Blinq</title><body style="margin:0;background:#f3f5f2;font:16px Arial,sans-serif;color:#20352b;display:grid;min-height:100vh;place-items:center"><main style="max-width:460px;margin:24px;padding:36px;border-radius:18px;background:white;text-align:center"><strong style="color:#1b503a">Blinq</strong><h1>Unsubscribe from Blinq updates?</h1><p style="line-height:1.6;color:#66736a">Confirm below to stop receiving newsletter emails.</p><form method="post"><button style="border:0;border-radius:8px;padding:12px 18px;background:#20382c;color:white;font-size:15px;cursor:pointer">Unsubscribe</button></form></main></body></html>`);
        }
        const subscriber = await NewsletterSubscriber.findOneAndUpdate({ unsubscribeToken: token, isSubscribed: true }, { $set: { isSubscribed: false } });
        const heading = subscriber ? "You’re unsubscribed" : "Subscription updated";
        const message = subscriber ? "You will no longer receive Blinq newsletter emails." : "This email is already unsubscribed or the link has expired.";
        return res.status(200).type("html").send(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${heading} · Blinq</title><body style="margin:0;background:#f3f5f2;font:16px Arial,sans-serif;color:#20352b;display:grid;min-height:100vh;place-items:center"><main style="max-width:460px;margin:24px;padding:36px;border-radius:18px;background:white;text-align:center"><strong style="color:#1b503a">Blinq</strong><h1>${heading}</h1><p style="line-height:1.6;color:#66736a">${message}</p></main></body></html>`);
    } catch (error) { return next(error); }
}

export async function sendNewsletter(req, res, next) {
    try {
        const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
        const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
        const subscriberIds = Array.isArray(req.body?.subscriberIds) ? [...new Set(req.body.subscriberIds.map(String))] : [];
        const fallbackOrigin = String(configuration.clientUrl || "").split(",")[0]?.trim() || "http://localhost:5173";
        const apiOrigin = process.env.PUBLIC_API_URL?.trim()
            ? new URL(process.env.PUBLIC_API_URL.trim()).origin
            : new URL(fallbackOrigin).origin;
        const htmlMessage = cleanNewsletterHtml(message, apiOrigin);
        const plainMessage = htmlMessage.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/gi, " ").replace(/\s+/g, " ").trim();

        if (!title || title.length > 180) throw inputError("Enter a newsletter title up to 180 characters.");
        if (!plainMessage || message.length > 50000) throw inputError("Enter a message up to 50,000 characters.");
        if (!subscriberIds.length || subscriberIds.length > 10000) throw inputError("Select at least one newsletter email.");
        if (subscriberIds.some((id) => !mongoose.isValidObjectId(id))) throw inputError("One or more selected email records are invalid. Refresh the list and try again.");
        if (!process.env.RESEND_API_KEY?.trim()) return res.status(503).json({ success: false, message: "Newsletter email sending is not configured. Set RESEND_API_KEY on the backend." });

        const subscribers = await NewsletterSubscriber.find({ _id: { $in: subscriberIds }, isSubscribed: true }).select("email unsubscribeToken").lean();
        if (subscribers.length !== subscriberIds.length) throw inputError("Some selected emails are no longer subscribed. Refresh the list and try again.");

        const escapedTitle = title.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
        const html = (subscriber) => `<div style="margin:0;background:#f3f5f2;padding:32px 12px;font-family:Arial,sans-serif;color:#20352b"><div style="max-width:640px;margin:0 auto;background:#fff;border:1px solid #e4e9e3;border-radius:16px;overflow:hidden"><div style="background:#17392e;padding:22px 28px;color:#fff;font-size:20px;font-weight:700">Blinq</div><div style="padding:30px 28px"><h1 style="margin:0 0 20px;font-size:26px;line-height:1.25">${escapedTitle}</h1><div style="font-size:15px;line-height:1.7;color:#46544b">${htmlMessage}</div><p style="margin:30px 0 0;border-top:1px solid #e6ebe6;padding-top:18px;color:#718078;font-size:12px">You received this update because you subscribed to Blinq news. <a href="${apiOrigin}/api/v1/newsletter/unsubscribe/${subscriber.unsubscribeToken}" style="color:#285d43">Unsubscribe</a></p></div></div></div>`;
        const sentSubscriberIds = [];
        const failedSubscriberIds = [];
        for (let offset = 0; offset < subscribers.length; offset += 5) {
            const batch = subscribers.slice(offset, offset + 5);
            const results = await Promise.allSettled(batch.map((subscriber) => sendEmail({ to: subscriber.email, subject: title, html: html(subscriber), text: `${title}\n\n${plainMessage}\n\nUnsubscribe: ${apiOrigin}/api/v1/newsletter/unsubscribe/${subscriber.unsubscribeToken}` })));
            results.forEach((result, index) => (result.status === "fulfilled" ? sentSubscriberIds : failedSubscriberIds).push(String(batch[index]._id)));
        }
        if (sentSubscriberIds.length) await NewsletterSubscriber.updateMany({ _id: { $in: sentSubscriberIds } }, { $set: { lastSentAt: new Date() } });
        return res.json({ success: true, message: `Newsletter sent to ${sentSubscriberIds.length} of ${subscribers.length} selected emails.`, data: { sent: sentSubscriberIds.length, failed: failedSubscriberIds.length, sentSubscriberIds, failedSubscriberIds } });
    } catch (error) {
        if (error.statusCode) return res.status(error.statusCode).json({ success: false, message: error.message });
        if (/RESEND_API_KEY is not configured/.test(error.message || "")) return res.status(503).json({ success: false, message: "Newsletter email sending is not configured. Set RESEND_API_KEY on the backend." });
        return next(error);
    }
}
