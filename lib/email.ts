import "server-only";
import { createTransport } from "nodemailer";

function transporter() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 465);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASSWORD;
  if (!host || !user || !pass) throw new Error("SMTP is not configured");
  return createTransport({ host, port, secure: port === 465, auth: { user, pass } });
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);
}

export async function sendVerificationEmail(to: string, code: string, firstName: string) {
  const safeName = escapeHtml(firstName);
  const from = process.env.SMTP_FROM || "PaySplit <noreply@talentnation.ai>";
  await transporter().sendMail({
    from,
    to,
    subject: "Your PaySplit verification code",
    text: `Hi ${firstName}, your PaySplit verification code is ${code}. It expires in 10 minutes.`,
    html: `<!doctype html><html><body style="margin:0;background:#f4f7fa;font-family:Arial,sans-serif;color:#15202b"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:36px 12px"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;background:#fff;border-radius:16px;padding:32px"><tr><td><div style="font-size:21px;font-weight:700;color:#33a7f5">PaySplit</div><h1 style="font-size:22px;margin:24px 0 8px">Verify your email</h1><p style="font-size:14px;line-height:1.6;color:#526171">Hi ${safeName}, enter this code to finish creating your PaySplit account.</p><div style="margin:24px 0;padding:16px;text-align:center;border-radius:10px;background:#f3f8fc;color:#15202b;font-size:30px;font-weight:700;letter-spacing:10px">${code}</div><p style="font-size:12px;line-height:1.6;color:#74808d">This code expires in 10 minutes. If you did not request it, you can ignore this email.</p></td></tr></table></td></tr></table></body></html>`,
  });
}

export async function sendEmail(message: { to: string; subject: string; text: string; html: string }) {
  await transporter().sendMail({ from: process.env.SMTP_FROM || "PaySplit <noreply@talentnation.ai>", ...message });
}
