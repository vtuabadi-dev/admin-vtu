CREATE TYPE "TipeCatatanJamaah" AS ENUM ('INSTAN', 'CUSTOM');

CREATE TABLE "master_catatan_instan" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "teks" TEXT NOT NULL,
    "kategori" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "urutan" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "master_catatan_instan_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "jamaah_catatan" (
    "id" TEXT NOT NULL,
    "jamaahId" TEXT NOT NULL,
    "tipe" "TipeCatatanJamaah" NOT NULL,
    "templateId" TEXT,
    "isi" TEXT NOT NULL,
    "petugas" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "jamaah_catatan_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "master_catatan_instan_isActive_urutan_idx" ON "master_catatan_instan"("isActive", "urutan");
CREATE INDEX "jamaah_catatan_jamaahId_createdAt_idx" ON "jamaah_catatan"("jamaahId", "createdAt");
CREATE INDEX "jamaah_catatan_templateId_idx" ON "jamaah_catatan"("templateId");

INSERT INTO "jamaah_catatan" ("id", "jamaahId", "tipe", "isi", "createdAt", "updatedAt")
SELECT 'legacy_' || "id", "id", 'CUSTOM', "catatanOperasional", "updatedAt", CURRENT_TIMESTAMP
FROM "jamaah"
WHERE "catatanOperasional" IS NOT NULL AND LENGTH(TRIM("catatanOperasional")) > 0
ON CONFLICT ("id") DO NOTHING;
