import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { auth } from "@/server/auth";
import { checkServerPermission } from "@/shared/lib/rbac-utils";
import { operationalDocumentRepo } from "@/server/repositories/operational-document.repository";

export async function GET(
  _request: NextRequest,
  { params }: { params: { id: string } },
) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  const perm = checkServerPermission(session, "sistem", "view");
  if (!perm.allowed) return NextResponse.json({ success: false, message: perm.reason }, { status: 403 });

  const doc = await operationalDocumentRepo.findById(params.id);
  if (!doc) return NextResponse.json({ success: false, message: "Dokumen tidak ditemukan" }, { status: 404 });

  return NextResponse.json({ success: true, data: doc });
}

export async function PUT(
  request: NextRequest,
  { params }: { params: { id: string } },
) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  const perm = checkServerPermission(session, "sistem", "edit");
  if (!perm.allowed) return NextResponse.json({ success: false, message: perm.reason }, { status: 403 });

  const body = await request.json();
  const doc = await operationalDocumentRepo.update(params.id, {
    title: body.title,
    content: body.content,
    status: body.status,
    effectiveDate: body.effectiveDate ? new Date(body.effectiveDate) : undefined,
    updatedBy: session.user.id ?? undefined,
  });

  return NextResponse.json({ success: true, data: doc });
}

export async function PATCH(
  _request: NextRequest,
  { params }: { params: { id: string } },
) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  const perm = checkServerPermission(session, "sistem", "edit");
  if (!perm.allowed) return NextResponse.json({ success: false, message: perm.reason }, { status: 403 });

  const doc = await operationalDocumentRepo.activateVersion(params.id, session.user.id ?? undefined);
  return NextResponse.json({ success: true, data: doc });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: { id: string } },
) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  const perm = checkServerPermission(session, "sistem", "delete");
  if (!perm.allowed) return NextResponse.json({ success: false, message: perm.reason }, { status: 403 });

  const existing = await operationalDocumentRepo.findById(params.id);
  if (!existing) return NextResponse.json({ success: false, message: "Dokumen tidak ditemukan" }, { status: 404 });
  if (existing.status === "ACTIVE") {
    return NextResponse.json(
      { success: false, message: "Dokumen yang sedang aktif tidak dapat dihapus. Aktifkan versi lain terlebih dahulu." },
      { status: 409 },
    );
  }

  try {
    const deleted = await operationalDocumentRepo.delete(params.id);
    if (!deleted) return NextResponse.json({ success: false, message: "Dokumen tidak ditemukan" }, { status: 404 });

    return NextResponse.json({ success: true, data: deleted });
  } catch (err) {
    if (err instanceof Error && err.message === "ACTIVE_DOCUMENT_CANNOT_BE_DELETED") {
      return NextResponse.json(
        { success: false, message: "Dokumen yang sedang aktif tidak dapat dihapus. Aktifkan versi lain terlebih dahulu." },
        { status: 409 },
      );
    }
    if (err instanceof Error && err.message === "DOCUMENT_DELETE_CONFLICT") {
      return NextResponse.json(
        { success: false, message: "Terjadi konflik saat menghapus dokumen. Silakan muat ulang dan coba lagi." },
        { status: 409 },
      );
    }
    throw err;
  }
}
