import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { auth } from "@/server/auth";
import { prisma } from "@/server/db/client";
import { checkServerPermission } from "@/shared/lib/rbac-utils";

function jsonError(error: unknown, fallback: string) {
  const typed = error as Error & { code?: string };
  return NextResponse.json({ success: false, message: typed.message || fallback }, { status: typed.code === "P2025" ? 404 : 500 });
}

function readTemplateFields(body: any) {
  const label = typeof body.label === "string" ? body.label.trim() : "";
  const teks = typeof body.teks === "string" ? body.teks.trim() : "";
  const kategori = typeof body.kategori === "string" ? body.kategori.trim() : "";
  const urutan = Number.isInteger(body.urutan) ? body.urutan : 0;
  return { label, teks, kategori: kategori || null, urutan };
}

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  const viewPermission = checkServerPermission(session, "manifest", "view");
  if (!viewPermission.allowed) return NextResponse.json({ success: false, message: viewPermission.reason }, { status: 403 });

  const includeInactive = request.nextUrl.searchParams.get("includeInactive") === "1";
  if (includeInactive) {
    const editPermission = checkServerPermission(session, "manifest", "edit");
    if (!editPermission.allowed) return NextResponse.json({ success: false, message: editPermission.reason }, { status: 403 });
  }
  try {
    const data = await prisma.masterCatatanInstan.findMany({
      where: includeInactive ? {} : { isActive: true },
      orderBy: [{ urutan: "asc" }, { label: "asc" }],
    });
    return NextResponse.json({ success: true, data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return jsonError(error, "Gagal memuat preset catatan");
  }
}

export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  const permission = checkServerPermission(session, "manifest", "edit");
  if (!permission.allowed) return NextResponse.json({ success: false, message: permission.reason }, { status: 403 });
  try {
    const fields = readTemplateFields(await request.json());
    if (!fields.label || fields.label.length > 120 || !fields.teks || fields.teks.length > 5000 || fields.kategori && fields.kategori.length > 80) {
      return NextResponse.json({ success: false, message: "Label, teks, atau kategori preset tidak valid" }, { status: 400 });
    }
    const data = await prisma.masterCatatanInstan.create({ data: fields });
    return NextResponse.json({ success: true, data }, { status: 201 });
  } catch (error) {
    return jsonError(error, "Gagal membuat preset catatan");
  }
}

export async function PATCH(request: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  const permission = checkServerPermission(session, "manifest", "edit");
  if (!permission.allowed) return NextResponse.json({ success: false, message: permission.reason }, { status: 403 });
  try {
    const body = await request.json();
    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) return NextResponse.json({ success: false, message: "ID preset wajib diisi" }, { status: 400 });
    const data: Record<string, unknown> = {};
    if (body.label !== undefined) {
      if (typeof body.label !== "string" || !body.label.trim() || body.label.trim().length > 120) return NextResponse.json({ success: false, message: "Label preset tidak valid" }, { status: 400 });
      data.label = body.label.trim();
    }
    if (body.teks !== undefined) {
      if (typeof body.teks !== "string" || !body.teks.trim() || body.teks.trim().length > 5000) return NextResponse.json({ success: false, message: "Teks preset tidak valid" }, { status: 400 });
      data.teks = body.teks.trim();
    }
    if (body.kategori !== undefined) {
      if (body.kategori !== null && (typeof body.kategori !== "string" || body.kategori.trim().length > 80)) return NextResponse.json({ success: false, message: "Kategori preset tidak valid" }, { status: 400 });
      data.kategori = typeof body.kategori === "string" ? body.kategori.trim() || null : null;
    }
    if (body.isActive !== undefined) {
      if (typeof body.isActive !== "boolean") return NextResponse.json({ success: false, message: "Status aktif preset tidak valid" }, { status: 400 });
      data.isActive = body.isActive;
    }
    if (body.urutan !== undefined) {
      if (!Number.isInteger(body.urutan)) return NextResponse.json({ success: false, message: "Urutan preset tidak valid" }, { status: 400 });
      data.urutan = body.urutan;
    }
    const updated = await prisma.masterCatatanInstan.update({ where: { id }, data });
    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    return jsonError(error, "Gagal memperbarui preset catatan");
  }
}

export async function DELETE(request: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  const permission = checkServerPermission(session, "manifest", "edit");
  if (!permission.allowed) return NextResponse.json({ success: false, message: permission.reason }, { status: 403 });
  try {
    const id = request.nextUrl.searchParams.get("id")?.trim();
    if (!id) return NextResponse.json({ success: false, message: "ID preset wajib diisi" }, { status: 400 });
    await prisma.masterCatatanInstan.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return jsonError(error, "Gagal menghapus preset catatan");
  }
}
