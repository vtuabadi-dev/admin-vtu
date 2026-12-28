import { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { auditRepo } from "@/server/repositories/audit.repository";
import { prisma } from "@/server/db/client";
import { rateLimitKey } from "@/server/lib/rate-limit";
import { consumePasswordResetRateLimit } from "@/server/services/password-reset-rate-limit";
import {
  getPasswordResetSecret,
  hashPasswordResetValue,
  validateResetPassword,
} from "@/server/services/password-reset-email";

const NO_STORE = { "Cache-Control": "no-store, max-age=0" };
const INVALID_MESSAGE = "Token reset tidak valid atau sudah kedaluwarsa. Mulai kembali proses reset password.";

function invalidResponse() {
  return NextResponse.json({ success: false, message: INVALID_MESSAGE }, { status: 400, headers: NO_STORE });
}

export async function POST(request: Request) {
  let body: { resetToken?: unknown; password?: unknown; confirmPassword?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, message: "Format permintaan tidak valid." }, { status: 400, headers: NO_STORE });
  }

  const resetToken = typeof body.resetToken === "string" ? body.resetToken : "";
  const password = typeof body.password === "string" ? body.password : "";
  const confirmPassword = typeof body.confirmPassword === "string" ? body.confirmPassword : "";
  if (!resetToken || resetToken.length > 128 || !password || !confirmPassword) return invalidResponse();
  if (password !== confirmPassword) {
    return NextResponse.json({ success: false, message: "Password dan konfirmasi tidak cocok." }, { status: 400, headers: NO_STORE });
  }
  const passwordError = validateResetPassword(password);
  if (passwordError) return NextResponse.json({ success: false, message: passwordError }, { status: 400, headers: NO_STORE });

  let secret: string;
  try {
    secret = getPasswordResetSecret();
  } catch {
    return NextResponse.json({ success: false, message: "Layanan reset password sementara belum tersedia." }, { status: 503, headers: NO_STORE });
  }
  const ipAllowed = await consumePasswordResetRateLimit(secret, "ip", rateLimitKey(request), 15 * 60 * 1000, 20);
  const tokenAllowed = await consumePasswordResetRateLimit(secret, "complete-token", resetToken, 15 * 60 * 1000, 5);
  if (!ipAllowed || !tokenAllowed) {
    return NextResponse.json({ success: false, message: "Terlalu banyak percobaan. Mulai kembali proses reset password." }, { status: 429, headers: NO_STORE });
  }

  const tokenHash = hashPasswordResetValue(secret, "reset-token", resetToken);
  const now = new Date();

  try {
    const record = await prisma.passwordResetOtp.findFirst({
      where: {
        resetTokenHash: tokenHash,
        resetTokenExpiresAt: { gt: now },
        verifiedAt: { not: null },
        usedAt: null,
      },
      include: { user: true },
    });
    if (!record) return invalidResponse();

    if (await bcrypt.compare(password, record.user.passwordHash)) {
      return NextResponse.json({ success: false, message: "Password baru harus berbeda dari password sebelumnya." }, { status: 400, headers: NO_STORE });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    await prisma.$transaction(async (tx) => {
      const changedUser = await tx.user.updateMany({
        where: { id: record.userId, passwordHash: record.user.passwordHash },
        data: { passwordHash, mustChangePassword: false },
      });
      if (changedUser.count !== 1) throw new Error("RESET_STATE_CHANGED");

      const consumed = await tx.passwordResetOtp.updateMany({
        where: {
          id: record.id,
          resetTokenHash: tokenHash,
          resetTokenExpiresAt: { gt: now },
          usedAt: null,
        },
        data: { usedAt: now, resetTokenHash: null },
      });
      if (consumed.count !== 1) throw new Error("RESET_STATE_CHANGED");

      await tx.passwordResetOtp.updateMany({
        where: { userId: record.userId, id: { not: record.id }, usedAt: null },
        data: { expiresAt: now, resetTokenHash: null },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    try {
      await auditRepo.create({
        userId: record.userId,
        userName: record.user.name,
        role: record.user.role as any,
        module: "sistem",
        action: "password_reset.email_otp",
        detail: "Password diperbarui setelah verifikasi OTP email",
        entityId: record.userId,
        entityType: "User",
      });
    } catch {
      console.warn("[password-reset] Audit write failed after password update.");
    }

    return NextResponse.json({ success: true, message: "Password berhasil diubah. Silakan masuk dengan password baru." }, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof Error && error.message === "RESET_STATE_CHANGED") return invalidResponse();
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") return invalidResponse();
    console.error("[password-reset] Password update failed.");
    return NextResponse.json({ success: false, message: "Reset password gagal diproses. Silakan coba kembali." }, { status: 500, headers: NO_STORE });
  }
}
