function escapeHtml(value = "") {
    return String(value).replace(/[&<>"']/g, (character) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}

export function passwordResetTemplate({ name, resetUrl }) {
    const safeName = escapeHtml(name || "there");
    const safeUrl = escapeHtml(resetUrl);

    return {
        subject: "Reset your Blinq password",
        text: `Hi ${name || "there"},\n\nUse this link to reset your Blinq password. It expires in 1 hour and works once:\n${resetUrl}\n\nIf you did not request this, you can ignore this email.`,
        html: `<!doctype html>
<html lang="en">
  <body style="margin:0;background:#f3f0e7;color:#202b27;font-family:Arial,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:36px 16px;background:#f3f0e7;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#faf9f5;border:1px solid #dedcd0;">
          <tr><td style="padding:28px 32px;background:#173d32;color:#f3f0e7;font-size:26px;font-weight:bold;">Blinq<span style="color:#aeb5a5;">.</span></td></tr>
          <tr><td style="padding:34px 32px 12px;"><p style="margin:0 0 10px;color:#718879;font-size:11px;font-weight:bold;letter-spacing:2px;">ACCOUNT SECURITY</p><h1 style="margin:0;font-family:Georgia,serif;font-size:32px;font-weight:normal;">Reset your password</h1></td></tr>
          <tr><td style="padding:0 32px 28px;font-size:15px;line-height:1.65;"><p>Hi ${safeName},</p><p>We received a request to reset your Blinq password. This link expires in one hour and can be used once.</p><p style="margin:26px 0;"><a href="${safeUrl}" style="display:inline-block;padding:14px 22px;background:#202b27;color:#fff;text-decoration:none;font-weight:bold;">Choose a new password</a></p><p style="font-size:12px;color:#667067;">If the button does not work, copy this link into your browser:<br><a href="${safeUrl}" style="color:#476b5d;overflow-wrap:anywhere;">${safeUrl}</a></p><p style="font-size:13px;color:#667067;">If you did not request a password reset, you can ignore this email.</p></td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`
    };
}
