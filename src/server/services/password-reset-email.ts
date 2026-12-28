import { createHmac } from "crypto";
import { createNodemailerProvider, createResendProvider } from "@/server/services/notify/providers";

export const PASSWORD_RESET_OTP_TTL_MS = 10 * 60 * 1000;
export const PASSWORD_RESET_TOKEN_TTL_MS = 10 * 60 * 1000;
export const PASSWORD_RESET_RESEND_COOLDOWN_MS = 60 * 1000;
export const PASSWORD_RESET_MAX_ATTEMPTS = 5;

export function normalizePasswordResetEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidPasswordResetEmail(email: string): boolean {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function getPasswordResetSecret(): string {
  const secret = process.env.PASSWORD_RESET_SECRET || process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("Password reset secret is not configured");
  }
  return secret;
}

export function hashPasswordResetValue(secret: string, purpose: "otp" | "reset-token" | "rate-limit", value: string): string {
  return createHmac("sha256", secret).update(`${purpose}:${value}`).digest("hex");
}

export function getPasswordResetEmailProvider() {
  const smtpUser = process.env.SMTP_USER || process.env.GMAIL_USER;
  const smtpPass = process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD;
  if (smtpUser && smtpPass) return createNodemailerProvider();
  if (process.env.RESEND_API_KEY) return createResendProvider();
  throw new Error("No transactional password-reset email provider configured");
}

export async function sendPasswordResetOtpEmail(email: string, otp: string): Promise<void> {
  const provider = getPasswordResetEmailProvider();
  if (provider.name !== "nodemailer" && provider.name !== "resend") {
    throw new Error("Password reset requires a transactional SMTP or Resend provider");
  }

  const result = await provider.send({
    channel: "email",
    recipient: email,
    subject: "Kode reset password VTU",
    body: [
      "Kami menerima permintaan untuk mengatur ulang password akun VTU Anda.",
      `Kode verifikasi Anda: ${otp}`,
      "Kode berlaku selama 10 menit dan hanya dapat dipakai satu kali. Jangan berikan kode ini kepada siapa pun.",
      "Jika Anda tidak meminta reset password, abaikan email ini.",
    ].join("\n\n"),
  });

  if (!result.success) throw new Error("Password reset email delivery failed");
}

export function validateResetPassword(password: string): string | null {
  if (password.length < 8) return "Password minimal 8 karakter.";
  if (Buffer.byteLength(password, "utf8") > 72) return "Password maksimal 72 byte.";
  if (!/[A-Z]/.test(password)) return "Password harus mengandung minimal 1 huruf kapital.";
  if (!/[a-z]/.test(password)) return "Password harus mengandung minimal 1 huruf kecil.";
  if (!/\d/.test(password)) return "Password harus mengandung minimal 1 angka.";
  return null;
}
