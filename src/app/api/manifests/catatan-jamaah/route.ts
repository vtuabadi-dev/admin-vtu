import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { auth } from "@/server/auth";
import { prisma } from "@/server/db/client";
import { checkServerPermission } from "@/shared/lib/rbac-utils";

const MAX_NOTE_LENGTH = 5000;

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  const permission = checkServerPermission(session, "manifest", "view");
  if (!permission.allowed) return NextResponse.json({ success: false, message: permission.reason }, { status: 403 });

  const keberangkatanId = request.nextUrl.searchParams.get("keberangkatanId")?.trim();
  if (!keberangkatanId) {
    return NextResponse.json({ success: false, message: "Paket keberangkatan wajib dipilih" }, { status: 400 });
  }

  try {
    const rows = await prisma.jamaah.findMany({
      where: {
        status: { not: "batal" },
        group: { paketKeberangkatanId: keberangkatanId },
        catatanOperasional: { not: null },
      },
      select: {
        id: true,
        registrationId: true,
        nomorPeserta: true,
        namaLengkap: true,
        catatanOperasional: true,
        group: { select: { namaGroup: true, kodeRegistrasi: true } },
      },
      orderBy: [{ namaLengkap: "asc" }, { createdAt: "asc" }],
    });

    const data = rows.filter((row) => row.catatanOperasional?.trim()).map((row) => ({
      id: row.id,
      registrationId: row.registrationId,
      nomorPeserta: row.nomorPeserta,
      namaLengkap: row.namaLengkap,
      catatan: row.catatanOperasional,
      groupName: row.group.namaGroup,
      groupCode: row.group.kodeRegistrasi,
    }));
    return NextResponse.json({ success: true, data, total: data.length }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ success: false, message: (error as Error).message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  const permission = checkServerPermission(session, "manifest", "edit");
  if (!permission.allowed) return NextResponse.json({ success: false, message: permission.reason }, { status: 403 });

  try {
    const body = await request.json();
    const jamaahId = typeof body.jamaahId === "string" ? body.jamaahId.trim() : "";
    if (!jamaahId || typeof body.catatan !== "string") {
      return NextResponse.json({ success: false, message: "ID jamaah dan catatan wajib diisi" }, { status: 400 });
    }

    const catatan = body.catatan.trim();
    if (catatan.length > MAX_NOTE_LENGTH) {
      return NextResponse.json({ success: false, message: `Catatan maksimal ${MAX_NOTE_LENGTH} karakter` }, { status: 400 });
    }

    const updated = await prisma.jamaah.update({
      where: { id: jamaahId },
      data: { catatanOperasional: catatan || null },
      select: { id: true, catatanOperasional: true },
    });
    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    const typedError = error as Error & { code?: string };
    const status = typedError.code === "P2025" ? 404 : 500;
    return NextResponse.json({ success: false, message: typedError.message }, { status });
  }
}
