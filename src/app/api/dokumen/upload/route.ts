import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { auth } from "@/server/auth";
import { checkServerPermission } from "@/shared/lib/rbac-utils";
import { getStorageAdapter } from "@/server/storage";
import { dokumenRepo } from "@/server/repositories";
import { checkRateLimit, rateLimitKey, getRateLimitConfig } from "@/server/lib/rate-limit";
import type { DokumenJenis } from "@/shared/types";
import { prisma } from "@/server/db/client";
import { withDocumentUploadLock } from "@/server/repositories/document-upload-lock";
import { formatStandardDocumentFileName, hasPackageTourLeader } from "@/shared/lib/file-standardization";

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB
const VALID_DOKUMEN_JENIS: DokumenJenis[] = ["ktp", "kk", "paspor", "akta", "pas_foto", "vaksin", "buku_nikah", "surat_lansia"];

function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 128);
}

export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  const perm = checkServerPermission(session, "dokumen", "create");
  if (!perm.allowed) return NextResponse.json({ success: false, message: perm.reason }, { status: 403 });

  // Rate limit uploads
  const rlKey = rateLimitKey(request, session);
  const rl = checkRateLimit(rlKey, getRateLimitConfig("upload"));
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, message: "Too many uploads. Try again later.", retryAfter: Math.ceil((rl.resetAt - Date.now()) / 1000) },
      { status: 429, headers: { "Retry-After": String(Math.ceil((rl.resetAt - Date.now()) / 1000)) } },
    );
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file") as File | null;
    const jamaahId = formData.get("jamaahId") as string | null;
    const rawJenis = (formData.get("jenisDokumen") || formData.get("jenis")) as string | null;

    if (!file || !jamaahId || !rawJenis) {
      return NextResponse.json({ success: false, message: "file, jamaahId, and jenisDokumen are required" }, { status: 400 });
    }

    const jenisDokumen = rawJenis as DokumenJenis;
    if (!VALID_DOKUMEN_JENIS.includes(jenisDokumen)) {
      return NextResponse.json({ success: false, message: "Jenis dokumen tidak valid" }, { status: 400 });
    }
    const passportPage = formData.get("passportPage");
    const isEndorsement = passportPage === "endorsement";
    if (passportPage !== null && (!isEndorsement || jenisDokumen !== "paspor")) {
      return NextResponse.json({ success: false, message: "Halaman endorsement hanya untuk paspor" }, { status: 400 });
    }

    if (!/^[a-zA-Z0-9_-]+$/.test(jamaahId) || jamaahId.length > 64) {
      return NextResponse.json({ success: false, message: "Invalid jamaahId" }, { status: 400 });
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json({ success: false, message: "File terlalu besar (max 10MB)" }, { status: 400 });
    }

    const ext = sanitizeFilename(file.name).split(".").pop()?.toLowerCase() || "jpg";
    const buffer = Buffer.from(await file.arrayBuffer());

    // Fetch jamaah & keberangkatan folder registry for manifest-based naming
    const jamaah = await prisma.jamaah.findUnique({
      where: { id: jamaahId },
      include: {
        group: {
          include: {
            keberangkatan: true,
          },
        },
      },
    });

    let targetFolderId: string | undefined;
    let formattedFileName = `${jamaahId}_${jenisDokumen}.${ext}`;

    if (jamaah) {
      const driveFolders = (jamaah.group?.keberangkatan?.driveFolderIds as any) || {};
      const regCode = jamaah.registrationId || jamaah.group?.kodeRegistrasi || jamaah.id;

      // ADR-0014: Determine accurate manifest sequential number
      let nomorManifest = 1;
      const manifestRow = await prisma.manifestRow.findFirst({
        where: { jamaahId: jamaah.id },
        select: { nomorUrut: true },
      });

      if (manifestRow?.nomorUrut) {
        nomorManifest = manifestRow.nomorUrut;
      } else if (jamaah.group?.paketKeberangkatanId) {
        // Compute chronological position within the package
        const keberangkatan = jamaah.group.keberangkatan;
        const hasTL = hasPackageTourLeader(keberangkatan);
        const offset = hasTL ? 2 : 1;

        // Fetch all groups under this package ordered chronologically
        const packageGroups = await prisma.registrationGroup.findMany({
          where: { paketKeberangkatanId: jamaah.group.paketKeberangkatanId },
          orderBy: { updatedAt: "asc" },
          include: {
            anggota: {
              where: { status: { not: "batal" as any } },
              orderBy: { createdAt: "asc" },
              select: { id: true },
            },
          },
        });

        let currentCounter = offset;
        for (const g of packageGroups) {
          for (const m of g.anggota) {
            if (m.id === jamaah.id) {
              nomorManifest = currentCounter;
              break;
            }
            currentCounter++;
          }
          if (nomorManifest !== 1 || (currentCounter > offset && nomorManifest === currentCounter)) break;
        }
      }

      // ADR-0014: [no urut manifest]-[4 digit id reg]-[nama manifest].[ext]
      formattedFileName = formatStandardDocumentFileName(nomorManifest, regCode, jamaah.namaLengkap, ext);

      // Pick subfolder by document type
      if (jenisDokumen === "paspor") targetFolderId = driveFolders.paspor;
      else if (jenisDokumen === "ktp") targetFolderId = driveFolders.ktp;
      else if (jenisDokumen === "pas_foto") targetFolderId = driveFolders.foto;
      else targetFolderId = driveFolders.dokumenLain;
    }

    if (isEndorsement) {
      formattedFileName = formattedFileName.replace(/\.[^.]+$/, (extension) => `-endorsement${extension}`);
    }
    const { dokumenItem, fileId, fileUrl } = await withDocumentUploadLock(jamaahId, jenisDokumen, async (tx) => {
      const storage = getStorageAdapter();
      const fileId = await storage.upload(formattedFileName, buffer, file.type || "image/jpeg", targetFolderId);
      const fileUrl = await storage.getUrl(fileId);
      const existing = await tx.dokumenItem.findFirst({ where: { jamaahId, jenis: jenisDokumen } });
      const data = {
        ...(isEndorsement ? { endorsementFileUrl: fileUrl, endorsementName: null } : { fileUrl }),
        uploadedAt: new Date(),
        fileStatus: "valid" as const,
        status: "processing" as const,
      };
      const row = existing
        ? await tx.dokumenItem.update({ where: { id: existing.id }, data })
        : await tx.dokumenItem.create({ data: { jamaahId, jenis: jenisDokumen, wajib: true, ...data } });

      return { dokumenItem: dokumenRepo.mapDokumen(row), fileId, fileUrl };
    });

    return NextResponse.json({
      success: true,
      data: {
        dokumen: dokumenItem,
        fileUrl,
        fileId,
        status: "uploaded",
      },
    });
  } catch (error) {
    return NextResponse.json({ success: false, message: (error as Error).message }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({ success: true, message: "Upload endpoint — use POST with multipart/form-data" });
}
