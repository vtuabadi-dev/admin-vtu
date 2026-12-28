import { randomInt } from "crypto";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db/client";
import { rateLimitKey } from "@/server/lib/rate-limit";
import { consumePasswordResetRateLimit } from "@/server/services/password-reset-rate-limit";
import {
  PASSWORD_RESET_OTP_TTL_MS,
  PASSWORD_RESET_RESEND_COOLDOWN_MS,
  getPasswordResetEmailProvider,
  getPasswordResetSecret,
  hashPasswordResetValue,
  isValidPasswordResetEmail,
  normalizePasswordResetEmail,
  sendPasswordResetOtpEmail,
} from "@/server/services/password-reset-email";

const NO_STORE = { "Cache-Control": "no-store, max-age=0" };
const GENERIC_MESSAGE = "Jika email terdaftar, kode verifikasi akan dikirim. Periksa kotak masuk atau spam.";

function genericResponse() {
  return NextResponse.json({ success: true, message: GENERIC_MESSAGE }, { headers: NO_STORE });
}

export async function POST(request: Request) {
  let body: { email?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, message: "Format permintaan tidak valid." }, { status: 400, headers: NO_STORE });
  }

  const email = typeof body.email === "string" ? normalizePasswordResetEmail(body.email) : "";
  if (!isValidPasswordResetEmail(email)) {
    return NextResponse.json({ success: false, message: "Alamat email tidak valid." }, { status: 400, headers: NO_STORE });
  }

  let secret: string;
  try {
    secret = getPasswordResetSecret();
    getPasswordResetEmailProvider();
  } catch {
    return NextResponse.json(
      { success: false, message: "Layanan reset password sementara belum tersedia. Hubungi Super Admin." },
      { status: 503, headers: NO_STORE }
    );
  }

  const ipAllowed = await consumePasswordResetRateLimit(secret, "ip", rateLimitKey(request), 15 * 60 * 1000, 20);
  if (!ipAllowed) return genericResponse();
  // Apply the same account-keyed throttle before lookup so response behavior
  // does not reveal whether the email belongs to a user.
  const emailAllowed = await consumePasswordResetRateLimit(secret, "request-email", email, 15 * 60 * 1000, 3);
  if (!emailAllowed) return genericResponse();

  try {
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true, email: true } });
    if (!user) return genericResponse();

    const now = new Date();
    const record = await prisma.$transaction(async (tx) => {
      const accountWindowStart = new Date(now.getTime() - 15 * 60 * 1000);
      const recentRequests = await tx.passwordResetOtp.count({
        where: { userId: user.id, createdAt: { gt: accountWindowStart } },
      });
      if (recentRequests >= 3) return null;

      const cooldownStart = new Date(now.getTime() - PASSWORD_RESET_RESEND_COOLDOWN_MS);
      const recent = await tx.passwordResetOtp.findFirst({
        where: { userId: user.id, usedAt: null, createdAt: { gt: cooldownStart } },
        select: { id: true },
      });
      if (recent) return null;

      await tx.passwordResetOtp.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { expiresAt: now, resetTokenHash: null, resetTokenExpiresAt: now },
      });

      const otp = String(randomInt(100000, 1000000));
      const created = await tx.passwordResetOtp.create({
        data: {
          userId: user.id,
          codeHash: hashPasswordResetValue(secret, "otp", `${user.id}:${otp}`),
          expiresAt: new Date(now.getTime() + PASSWORD_RESET_OTP_TTL_MS),
        },
        select: { id: true },
      });
      return { ...created, otp };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (!record) return genericResponse();

    try {
      await sendPasswordResetOtpEmail(user.email, record.otp);
    } catch {
      await prisma.passwordResetOtp.updateMany({
        where: { id: record.id, usedAt: null },
        data: { expiresAt: new Date() },
      });
      console.error("[password-reset] Email delivery failed; OTP invalidated.");
    }
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return genericResponse();
    }
    console.error("[password-reset] Request processing failed.");
  }

  return genericResponse();
}
