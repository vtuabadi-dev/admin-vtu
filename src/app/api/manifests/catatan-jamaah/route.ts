import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { auth } from "@/server/auth";
import { prisma } from "@/server/db/client";
import { checkServerPermission } from "@/shared/lib/rbac-utils";

const MAX_NOTE_LENGTH = 5000;
const NOTE_TYPES = ["INSTAN", "CUSTOM"] as const;

function errorResponse(error: unknown, fallback: string) {
  const typed = error as Error & { code?: string };
  const status = typed.code === "P2025" ? 404 : 500;
  return NextResponse.json({ success: false, message: typed.message || fallback }, { status });
}

function withLegacyFallback(row: any) {
  const notes = row.catatanOperasionalList || [];
  if (notes.length || !row.catatanOperasional?.trim()) return notes;
  return [{
    id: `legacy_${row.id}`,
    jamaahId: row.id,
    tipe: "CUSTOM",
    templateId: null,
    isi: row.catatanOperasional,
    petugas: null,
    createdAt: row.updatedAt,
    updatedAt: row.updatedAt,
    legacy: true,
  }];
}

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  const permission = checkServerPermission(session, "manifest", "view");
  if (!permission.allowed) return NextResponse.json({ success: false, message: permission.reason }, { status: 403 });

  const jamaahId = request.nextUrl.searchParams.get("jamaahId")?.trim();
  const keberangkatanId = request.nextUrl.searchParams.get("keberangkatanId")?.trim();
  if (!jamaahId && !keberangkatanId) {
    return NextResponse.json({ success: false, message: "jamaahId atau keberangkatanId wajib diisi" }, { status: 400 });
  }

  try {
    if (jamaahId) {
      const row = await prisma.jamaah.findUnique({
        where: { id: jamaahId },
        select: {
          id: true, namaLengkap: true, catatanOperasional: true, updatedAt: true,
          catatanOperasionalList: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] },
        },
      });
      if (!row) return NextResponse.json({ success: false, message: "Jamaah tidak ditemukan" }, { status: 404 });
      return NextResponse.json({ success: true, data: withLegacyFallback(row) }, { headers: { "Cache-Control": "no-store" } });
    }

    const rows = await prisma.jamaah.findMany({
      where: { status: { not: "batal" }, group: { paketKeberangkatanId: keberangkatanId! } },
      select: {
        id: true, registrationId: true, nomorPeserta: true, namaLengkap: true,
        catatanOperasional: true, updatedAt: true,
        group: { select: { namaGroup: true, kodeRegistrasi: true } },
        catatanOperasionalList: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] },
      },
      orderBy: [{ namaLengkap: "asc" }, { createdAt: "asc" }],
    });
    const data = rows.map((row) => ({
      id: row.id,
      registrationId: row.registrationId,
      nomorPeserta: row.nomorPeserta,
      namaLengkap: row.namaLengkap,
      groupName: row.group.namaGroup,
      groupCode: row.group.kodeRegistrasi,
      catatanList: withLegacyFallback(row),
    })).filter((row) => row.catatanList.length > 0);
    return NextResponse.json({ success: true, data, total: data.length }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error, "Gagal memuat catatan jamaah");
  }
}

export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  const permission = checkServerPermission(session, "manifest", "edit");
  if (!permission.allowed) return NextResponse.json({ success: false, message: permission.reason }, { status: 403 });

  try {
    const body = await request.json();
    const jamaahId = typeof body.jamaahId === "string" ? body.jamaahId.trim() : "";
    const tipe = body.tipe;
    const templateId = typeof body.templateId === "string" ? body.templateId.trim() : null;
    let isi = typeof body.isi === "string" ? body.isi.trim() : "";
    if (!jamaahId || !NOTE_TYPES.includes(tipe)) {
      return NextResponse.json({ success: false, message: "Jamaah dan tipe catatan wajib dipilih" }, { status: 400 });
    }
    if (tipe === "INSTAN") {
      if (!templateId) return NextResponse.json({ success: false, message: "Preset catatan wajib dipilih" }, { status: 400 });
      const template = await prisma.masterCatatanInstan.findFirst({ where: { id: templateId, isActive: true } });
      if (!template) return NextResponse.json({ success: false, message: "Preset tidak ditemukan atau tidak aktif" }, { status: 404 });
      isi = template.teks.trim();
    }
    if (!isi || isi.length > MAX_NOTE_LENGTH) {
      return NextResponse.json({ success: false, message: `Isi catatan wajib diisi dan maksimal ${MAX_NOTE_LENGTH} karakter` }, { status: 400 });
    }
    const jamaahExists = await prisma.jamaah.findUnique({ where: { id: jamaahId }, select: { id: true } });
    if (!jamaahExists) return NextResponse.json({ success: false, message: "Jamaah tidak ditemukan" }, { status: 404 });

    const note = await prisma.jamaahCatatan.create({
      data: {
        jamaahId,
        tipe,
        templateId: tipe === "INSTAN" ? templateId : null,
        isi,
        petugas: session.user.name || session.user.email || null,
      },
    });
    return NextResponse.json({ success: true, data: note }, { status: 201 });
  } catch (error) {
    return errorResponse(error, "Gagal menambahkan catatan jamaah");
  }
}

export async function PATCH(request: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  const permission = checkServerPermission(session, "manifest", "edit");
  if (!permission.allowed) return NextResponse.json({ success: false, message: permission.reason }, { status: 403 });

  try {
    const body = await request.json();
    // Backward-compatible update for clients that still use the original single-note field.
    if (typeof body.jamaahId === "string" && typeof body.catatan === "string" && !body.catatanId) {
      const catatan = body.catatan.trim();
      if (catatan.length > MAX_NOTE_LENGTH) return NextResponse.json({ success: false, message: `Catatan maksimal ${MAX_NOTE_LENGTH} karakter` }, { status: 400 });
      const updated = await prisma.jamaah.update({ where: { id: body.jamaahId.trim() }, data: { catatanOperasional: catatan || null }, select: { id: true, catatanOperasional: true } });
      return NextResponse.json({ success: true, data: updated });
    }

    const catatanId = typeof body.catatanId === "string" ? body.catatanId.trim() : "";
    const isi = typeof body.isi === "string" ? body.isi.trim() : "";
    if (!catatanId || !isi || isi.length > MAX_NOTE_LENGTH) {
      return NextResponse.json({ success: false, message: `ID dan isi catatan wajib diisi (maksimal ${MAX_NOTE_LENGTH} karakter)` }, { status: 400 });
    }
    if (catatanId.startsWith("legacy_")) {
      const jamaahId = catatanId.slice("legacy_".length);
      const [updated] = await prisma.$transaction([
        prisma.jamaahCatatan.update({ where: { id: catatanId }, data: { isi } }),
        prisma.jamaah.update({ where: { id: jamaahId }, data: { catatanOperasional: isi } }),
      ]);
      return NextResponse.json({ success: true, data: updated });
    }
    const updated = await prisma.jamaahCatatan.update({ where: { id: catatanId }, data: { isi } });
    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    return errorResponse(error, "Gagal memperbarui catatan jamaah");
  }
}

export async function DELETE(request: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  const permission = checkServerPermission(session, "manifest", "edit");
  if (!permission.allowed) return NextResponse.json({ success: false, message: permission.reason }, { status: 403 });

  try {
    const catatanId = request.nextUrl.searchParams.get("catatanId")?.trim();
    if (!catatanId) return NextResponse.json({ success: false, message: "catatanId wajib diisi" }, { status: 400 });
    if (catatanId.startsWith("legacy_")) {
      const jamaahId = catatanId.slice("legacy_".length);
      await prisma.$transaction([
        prisma.jamaahCatatan.delete({ where: { id: catatanId } }),
        prisma.jamaah.update({ where: { id: jamaahId }, data: { catatanOperasional: null } }),
      ]);
    } else {
      await prisma.jamaahCatatan.delete({ where: { id: catatanId } });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error, "Gagal menghapus catatan jamaah");
  }
}
