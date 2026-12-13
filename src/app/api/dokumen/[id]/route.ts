import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { prisma } from "@/server/db/client";
import { auditRepo } from "@/server/repositories/audit.repository";
import { withDocumentUploadLock } from "@/server/repositories/document-upload-lock";
import { getDocumentDriveFileId, trashDocumentDriveFile } from "@/server/storage/google-drive";
import { checkServerPermission } from "@/shared/lib/rbac-utils";

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }
  const permission = checkServerPermission(session, "dokumen", "create");
  if (!permission.allowed) {
    return NextResponse.json({ success: false, message: permission.reason }, { status: 403 });
  }

  try {
    const existing = await prisma.dokumenItem.findUnique({
      where: { id: params.id },
      select: { jamaahId: true, jenis: true },
    });
    if (!existing) {
      return NextResponse.json({ success: false, message: "Dokumen tidak ditemukan" }, { status: 404 });
    }

    const uploadedAt = new URL(request.url).searchParams.get("uploadedAt");
    const result = await withDocumentUploadLock(existing.jamaahId, existing.jenis, async (tx) => {
      const doc = await tx.dokumenItem.findUnique({ where: { id: params.id } });
      if (!doc) return "missing";
      if ((doc.uploadedAt?.toISOString() ?? null) !== uploadedAt) return "changed";

      const fileIds = new Set<string>();
      for (const reference of [doc.fileUrl, doc.endorsementFileUrl]) {
        if (!reference || reference.startsWith("data:")) continue;
        const fileId = getDocumentDriveFileId(reference);
        if (!fileId) return "unsupported";
        fileIds.add(fileId);
      }

      for (const fileId of Array.from(fileIds)) {
        const otherDocs = await tx.dokumenItem.findMany({
          where: {
            id: { not: doc.id },
            OR: [{ fileUrl: { contains: fileId } }, { endorsementFileUrl: { contains: fileId } }],
          },
          select: { fileUrl: true, endorsementFileUrl: true },
        });
        const isShared = otherDocs.some((other) =>
          [other.fileUrl, other.endorsementFileUrl].some((ref) => ref && getDocumentDriveFileId(ref) === fileId)
        );
        if (!isShared) await trashDocumentDriveFile(fileId);
      }

      await tx.dokumenItem.delete({ where: { id: doc.id } });
      return "deleted";
    });

    if (result === "missing") {
      return NextResponse.json({ success: false, message: "Dokumen tidak ditemukan" }, { status: 404 });
    }
    if (result === "changed") {
      return NextResponse.json({ success: false, message: "Dokumen sudah berubah. Muat ulang sebelum menghapus." }, { status: 409 });
    }
    if (result === "unsupported") {
      return NextResponse.json({ success: false, message: "Lokasi file belum didukung untuk penghapusan." }, { status: 422 });
    }

    await auditRepo.create({
      userId: session.user.id!,
      userName: session.user.name ?? "Unknown",
      role: session.user.role ?? "admin_operasional",
      module: "dokumen",
      action: "dokumen.delete",
      detail: `Menghapus unggahan ${existing.jenis} jamaah ${existing.jamaahId}`,
      entityId: params.id,
      entityType: "DokumenItem",
    }).catch((error) => console.warn("[dokumen] Gagal mencatat penghapusan:", error));

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[dokumen] Gagal menghapus unggahan:", error);
    return NextResponse.json({ success: false, message: "Gagal menghapus dokumen. Silakan coba lagi." }, { status: 500 });
  }
}
