import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { auth } from "@/server/auth";
import { checkServerPermission } from "@/shared/lib/rbac-utils";
import { getExpectedFields, processDocument } from "@/server/services/ocr.service";
import { getStorageAdapter } from "@/server/storage";
import type { DokumenJenis } from "@/shared/types";

import { dokumenRepo } from "@/server/repositories";
import { prisma } from "@/server/db/client";

export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  const perm = checkServerPermission(session, "dokumen", "edit");
  if (!perm.allowed) return NextResponse.json({ success: false, message: perm.reason }, { status: 403 });

  try {
    const contentType = request.headers.get("content-type") || "";
    let dokumenId: string | undefined;
    let fileUrl: string | undefined;
    let jenis: DokumenJenis;
    let mode: string | undefined;
    let forceFresh = false;
    let buffer: Buffer;
    let endorsementUpload: { fileUrl: string; uploadedAt: Date | null } | undefined;

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file") as File | null;
      jenis = (formData.get("jenisDokumen") || formData.get("jenis")) as DokumenJenis;
      dokumenId = (formData.get("dokumenId") as string) || undefined;
      const namaJamaah = (formData.get("namaJamaah") as string) || undefined;
      const nikJamaah = (formData.get("nikJamaah") as string) || undefined;
      if (!mode && jenis === "kk" && (namaJamaah || nikJamaah)) {
        mode = `kk_target:${namaJamaah || ""}${nikJamaah ? `|${nikJamaah}` : ""}`;
      }
      forceFresh = formData.get("forceFresh") === "true";

      if (!file || !jenis) {
        return NextResponse.json({ success: false, message: "file and jenis are required" }, { status: 400 });
      }

      buffer = Buffer.from(await file.arrayBuffer());
    } else {
      const body = (await request.json()) as {
        dokumenId?: string;
        fileUrl?: string;
        jenis: DokumenJenis;
        mode?: string;
        namaJamaah?: string;
        nikJamaah?: string;
        forceFresh?: boolean;
        ocrData?: Record<string, any>;
      };

      dokumenId = body.dokumenId;
      fileUrl = body.fileUrl;
      jenis = body.jenis;
      mode = body.mode;
      if (!mode && jenis === "kk" && (body.namaJamaah || body.nikJamaah)) {
        mode = `kk_target:${body.namaJamaah || ""}${body.nikJamaah ? `|${body.nikJamaah}` : ""}`;
      }
      forceFresh = Boolean(body.forceFresh);

      if (mode === "paspor_endorsement_nama") {
        const doc = dokumenId && jenis === "paspor"
          ? await prisma.dokumenItem.findUnique({ where: { id: dokumenId } })
          : null;
        if (!doc || doc.jenis !== "paspor" || !doc.endorsementFileUrl) {
          return NextResponse.json({ success: false, message: "Halaman endorsement belum diunggah" }, { status: 400 });
        }
        fileUrl = doc.endorsementFileUrl;
        endorsementUpload = { fileUrl, uploadedAt: doc.uploadedAt };
      }

      // Jika ocrData sudah tersedia dan dokumenId diberikan, langsung simpan ke DB
      if (dokumenId && body.ocrData && !endorsementUpload) {
        const saved = await dokumenRepo.saveOcrResult(dokumenId, body.ocrData as any);
        return NextResponse.json({ success: true, data: saved.ocrData });
      }

      if (dokumenId && jenis === "paspor" && !endorsementUpload) {
        const passport = await prisma.dokumenItem.findUnique({
          where: { id: dokumenId },
          select: { jenis: true, fileUrl: true, endorsementFileUrl: true },
        });
        if (!passport?.fileUrl || passport.jenis !== "paspor") {
          return NextResponse.json({ success: false, message: "Halaman biodata paspor belum diunggah" }, { status: 400 });
        }
        fileUrl = passport.fileUrl;
        if (passport.endorsementFileUrl) mode = "paspor_tanpa_nama";
      }

      if (!jenis) {
        return NextResponse.json({ success: false, message: "jenis is required" }, { status: 400 });
      }
      if (!fileUrl && !dokumenId) {
        return NextResponse.json({ success: false, message: "fileUrl or dokumenId is required" }, { status: 400 });
      }

      // Download file dari storage ke memory buffer — tanpa filesystem
      let cleanFileId = fileUrl || "";
      if (cleanFileId.includes("id=")) {
        cleanFileId = cleanFileId.split("id=")[1]?.split("&")[0] || cleanFileId;
      }
      cleanFileId = cleanFileId.replace(/^https?:\/\/[^\/]+\//, "").replace(/^\//, "");

      const storage = getStorageAdapter();
      buffer = fileUrl?.startsWith("data:")
        ? Buffer.from(fileUrl.slice(fileUrl.indexOf(",") + 1), "base64")
        : await storage.download(cleanFileId);
    }

    // OCR langsung dari buffer — tanpa write/read/delete temp file
    const ocrResult = await processDocument(buffer, jenis, 0, mode, forceFresh);

    if (!ocrResult.success) {
      return NextResponse.json({
        success: false,
        message: ocrResult.rawText || "OCR processing failed",
        details: ocrResult.rawText,
      }, { status: 500 });
    }

    // Convert OCR result to OcrData format
    const ocrData: Record<string, any> = {
      confidence: ocrResult.overallConfidence,
      rawText: ocrResult.rawText,
    };

    // Extract fields from OCR result
    const passportFields = jenis === "paspor"
      ? getExpectedFields("paspor").filter((field) => mode !== "paspor_tanpa_nama" || field !== "namaLengkap")
      : null;
    for (const field of ocrResult.fields) {
      if (endorsementUpload && field.field !== "namaLengkap") continue;
      if (passportFields && !passportFields.includes(field.field)) continue;
      if (field.value) {
        try {
          if (typeof field.value === "string" && (field.value.startsWith("[") || field.value.startsWith("{"))) {
            ocrData[field.field] = JSON.parse(field.value);
          } else {
            ocrData[field.field] = field.value;
          }
        } catch {
          ocrData[field.field] = field.value;
        }
      }
    }

    // Persist OCR result and sync Jamaah & ManifestRow only when dokumenId is provided
    if (dokumenId && endorsementUpload) {
      if (typeof ocrData.namaLengkap !== "string" || !ocrData.namaLengkap.trim()) {
        return NextResponse.json({ success: false, message: "Nama pada halaman endorsement tidak terbaca" }, { status: 422 });
      }
      ocrData.namaLengkap = ocrData.namaLengkap.trim().toUpperCase();
      const saved = await dokumenRepo.saveEndorsementName(dokumenId, endorsementUpload.fileUrl, endorsementUpload.uploadedAt, ocrData.namaLengkap);
      if (!saved) {
        return NextResponse.json({ success: false, message: "Unggahan endorsement sudah berubah" }, { status: 409 });
      }
      return NextResponse.json({ success: true, data: { namaLengkap: ocrData.namaLengkap } });
    } else if (dokumenId) {
      const saved = await dokumenRepo.saveOcrResult(dokumenId, ocrData as any);
      return NextResponse.json({ success: true, data: saved.ocrData });
    }

    return NextResponse.json({ success: true, data: ocrData });
  } catch (error) {
    return NextResponse.json({ success: false, message: (error as Error).message }, { status: 500 });
  }
}
