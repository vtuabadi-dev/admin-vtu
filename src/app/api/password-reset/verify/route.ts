import { randomBytes, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/server/db/client";
import { rateLimitKey } from "@/server/lib/rate-limit";
import { consumePasswordResetRateLimit } from "@/server/services/password-reset-rate-limit";
import {
  PASSWORD_RESET_MAX_ATTEMPTS,
  PASSWORD_RESET_TOKEN_TTL_MS,
  getPasswordResetSecret,
  hashPasswordResetValue,
  isValidPasswordResetEmail,
  normalizePasswordResetEmail,
} from "@/server/services/password-reset-email";

const NO_STORE = { "Cache-Control": "no-store, max-age=0" };
const INVALID_MESSAGE = "Kode tidak valid, sudah kedaluwarsa, atau batas percobaan tercapai. Minta kode baru lalu coba lagi.";

function invalidResponse() {
  return NextResponse.json({ success: false, message: INVALID_MESSAGE }, { status: 400, headers: NO_STORE });
}

export async function POST(request: Request) {
  let body: { email?: unknown; otp?: unknown };
  try {
    body = await request.json();
  } catch {
    return invalidResponse();
  }

  const email = typeof body.email === "string" ? normalizePasswordResetEmail(body.email) : "";
  const otp = typeof body.otp === "string" ? body.otp.trim() : "";
  if (!isValidPasswordResetEmail(email) || !/^\d{6}$/.test(otp)) return invalidResponse();

  let secret: string;
  try {
    secret = getPasswordResetSecret();
  } catch {
    return NextResponse.json({ success: false, message: "Layanan reset password sementara belum tersedia." }, { status: 503, headers: NO_STORE });
  }
  const ipAllowed = await consumePasswordResetRateLimit(secret, "ip", rateLimitKey(request), 15 * 60 * 1000, 20);
  const emailAllowed = await consumePasswordResetRateLimit(secret, "verify-email", email, 15 * 60 * 1000, 10);
  if (!ipAllowed || !emailAllowed) return invalidResponse();

  try {
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (!user) return invalidResponse();

    const now = new Date();
    const record = await prisma.passwordResetOtp.findFirst({
      where: {
        userId: user.id,
        usedAt: null,
        verifiedAt: null,
        expiresAt: { gt: now },
        attempts: { lt: PASSWORD_RESET_MAX_ATTEMPTS },
      },
      orderBy: { createdAt: "desc" },
    });
    if (!record) return invalidResponse();

    const expectedHash = Buffer.from(record.codeHash, "hex");
    const receivedHash = Buffer.from(hashPasswordResetValue(secret, "otp", `${user.id}:${otp}`), "hex");
    const matches = expectedHash.length === receivedHash.length && timingSafeEqual(expectedHash, receivedHash);
    const attemptsAtLimit = record.attempts + 1 >= PASSWORD_RESET_MAX_ATTEMPTS;

    if (!matches) {
      await prisma.passwordResetOtp.updateMany({
        where: {
          id: record.id,
          attempts: record.attempts,
          usedAt: null,
          verifiedAt: null,
          expiresAt: { gt: now },
        },
        data: {
          attempts: { increment: 1 },
          ...(attemptsAtLimit ? { usedAt: now } : {}),
        },
      });
      return invalidResponse();
    }

    const resetToken = randomBytes(32).toString("base64url");
    const tokenHash = hashPasswordResetValue(secret, "reset-token", resetToken);
    const updated = await prisma.passwordResetOtp.updateMany({
      where: {
        id: record.id,
        attempts: record.attempts,
        usedAt: null,
        verifiedAt: null,
        expiresAt: { gt: now },
      },
      data: {
        attempts: { increment: 1 },
        verifiedAt: now,
        resetTokenHash: tokenHash,
        resetTokenExpiresAt: new Date(now.getTime() + PASSWORD_RESET_TOKEN_TTL_MS),
      },
    });

    if (updated.count !== 1) return invalidResponse();
    return NextResponse.json(
      { success: true, resetToken, expiresInSeconds: PASSWORD_RESET_TOKEN_TTL_MS / 1000 },
      { headers: NO_STORE }
    );
  } catch {
    console.error("[password-reset] OTP verification failed.");
    return invalidResponse();
  }
}
