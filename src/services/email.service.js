const RESEND_API_URL = "https://api.resend.com/emails";

/** Send an application email through Resend. Keep provider calls in this shared service. */
export async function sendEmail({ to, subject, html, text, replyTo }) {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    if (!apiKey) throw new Error("RESEND_API_KEY is not configured.");
    if (!subject || !html) throw new Error("Email subject and HTML content are required.");

    const payload = {
        from: process.env.RESEND_FROM_EMAIL?.trim() || "Blinq <onboarding@resend.dev>",
        to: Array.isArray(to) ? to : [to],
        subject,
        html,
        ...(text ? { text } : {}),
        ...(replyTo ? { reply_to: replyTo } : {})
    };

    const response = await fetch(RESEND_API_URL, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify(payload)
    });
    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
        const reason = typeof result.message === "string" ? result.message : "Resend rejected the email request.";
        throw new Error(`Email delivery failed (${response.status}): ${reason}`);
    }

    return result;
}
