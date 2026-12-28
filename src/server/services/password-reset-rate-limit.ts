import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db/client";
import { hashPasswordResetValue } from "@/server/services/password-reset-email";

let lastCleanupAt = 0;

/** Persisted compare-and-swap limiter so separate serverless instances share the same buckets. */
export async function consumePasswordResetRateLimit(
  secret: string,
  scope: "ip" | "request-email" | "verify-email" | "complete-token",
  identity: string,
  windowMs: number,
  maxHits: number
): Promise<boolean> {
  const keyHash = hashPasswordResetValue(secret, "rate-limit", `${scope}:${identity}`);
  if (Date.now() - lastCleanupAt > 30 * 60 * 1000) {
    lastCleanupAt = Date.now();
    try {
      await prisma.passwordResetRateLimit.deleteMany({
        where: { windowExpiresAt: { lt: new Date(Date.now() - 60 * 60 * 1000) } },
      });
    } catch {
      console.warn("[password-reset] Expired rate limit cleanup failed.");
    }
  }

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const result = await prisma.$transaction(async (tx) => {
        const now = new Date();
        const bucket = await tx.passwordResetRateLimit.findUnique({ where: { keyHash } });
        if (!bucket) {
          await tx.passwordResetRateLimit.create({
            data: { keyHash, hits: 1, windowExpiresAt: new Date(now.getTime() + windowMs) },
          });
          return true;
        }

        if (bucket.windowExpiresAt <= now) {
          const reset = await tx.passwordResetRateLimit.updateMany({
            where: { id: bucket.id, hits: bucket.hits, windowExpiresAt: bucket.windowExpiresAt },
            data: { hits: 1, windowExpiresAt: new Date(now.getTime() + windowMs) },
          });
          return reset.count === 1 ? true : null;
        }

        if (bucket.hits >= maxHits) return false;
        const incremented = await tx.passwordResetRateLimit.updateMany({
          where: { id: bucket.id, hits: bucket.hits, windowExpiresAt: bucket.windowExpiresAt },
          data: { hits: { increment: 1 } },
        });
        return incremented.count === 1 ? true : null;
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

      if (result !== null) return result;
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || !["P2002", "P2034"].includes(error.code)) {
        console.error("[password-reset] Persistent rate limit check failed.");
        return false;
      }
    }
  }

  return false;
}
