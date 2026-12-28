CREATE TABLE "password_reset_otps" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "verifiedAt" TIMESTAMP(3),
    "resetTokenHash" TEXT,
    "resetTokenExpiresAt" TIMESTAMP(3),
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_reset_otps_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "password_reset_otps_resetTokenHash_key" ON "password_reset_otps"("resetTokenHash");
CREATE INDEX "password_reset_otps_userId_createdAt_idx" ON "password_reset_otps"("userId", "createdAt");
CREATE INDEX "password_reset_otps_userId_usedAt_expiresAt_idx" ON "password_reset_otps"("userId", "usedAt", "expiresAt");
CREATE INDEX "password_reset_otps_expiresAt_idx" ON "password_reset_otps"("expiresAt");
CREATE INDEX "password_reset_otps_resetTokenExpiresAt_idx" ON "password_reset_otps"("resetTokenExpiresAt");

CREATE TABLE "password_reset_rate_limits" (
    "id" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "hits" INTEGER NOT NULL DEFAULT 0,
    "windowExpiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "password_reset_rate_limits_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "password_reset_rate_limits_keyHash_key" ON "password_reset_rate_limits"("keyHash");
CREATE INDEX "password_reset_rate_limits_windowExpiresAt_idx" ON "password_reset_rate_limits"("windowExpiresAt");
