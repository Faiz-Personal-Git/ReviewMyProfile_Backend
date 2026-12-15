export function signInOtpTemplate({ name, code }) {
    const safeName = String(name || "there").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
    const safeCode = String(code).replace(/\D/g, "").slice(0, 6);
    return {
        subject: "Your Blinq sign-in code",
        text: `Hi ${name || "there"},\n\nYour Blinq one-time sign-in code is ${safeCode}. It expires in 10 minutes. If you did not request it, you can ignore this email.`,
        html: `<div style="margin:0;background:#f5f3ec;padding:36px 16px;font-family:Arial,sans-serif;color:#202b27"><div style="max-width:480px;margin:0 auto;background:#fff;border:1px solid #e5e4dd;border-radius:16px;padding:32px"><p style="margin:0 0 20px;color:#68776d;font-size:12px;font-weight:bold;letter-spacing:2px">BLINQ ACCOUNT</p><h1 style="margin:0 0 14px;font-size:26px">Your sign-in code</h1><p style="margin:0 0 24px;line-height:1.6">Hi ${safeName}, enter this one-time code to sign in:</p><p style="margin:0 0 24px;padding:16px;background:#f5f7f4;border-radius:10px;text-align:center;color:#143b2d;font-size:32px;font-weight:bold;letter-spacing:8px">${safeCode}</p><p style="margin:0;color:#68776d;font-size:13px;line-height:1.6">This code expires in 10 minutes. If you did not request it, you can ignore this email.</p></div></div>`
    };
}
