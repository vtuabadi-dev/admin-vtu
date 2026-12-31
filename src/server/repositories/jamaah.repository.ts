import { prisma } from "@/server/db/client";
import { dokumenRepo } from "./dokumen.repository";
import type {
  Jamaah,
  StatusJamaah,
  ReadinessLevel,
  JamaahReadinessResult,
  ReadinessCheckItem,
} from "@/shared/types";

function mapJamaah(row: any): Jamaah {
  return {
    id: row.id,
    registrationId: row.registrationId,
    groupId: row.groupId,
    nomorPeserta: row.nomorPeserta,
    namaLengkap: row.namaLengkap,
    namaAyah: row.namaAyah,
    jenisKelamin: row.jenisKelamin,
    tempatLahir: row.tempatLahir,
    tanggalLahir: row.tanggalLahir.toISOString(),
    nik: row.nik,
    nomorPaspor: row.nomorPaspor,
    masaBerlakuPaspor: row.masaBerlakuPaspor.toISOString(),
    nomorTelepon: row.nomorTelepon,
    email: row.email,
    alamat: row.alamat,
    provinsi: row.provinsi,
    kota: row.kota,
    kecamatan: row.kecamatan,
    kelurahan: row.kelurahan,
    tandaTanganDigital: row.tandaTanganDigital,
    syaratDisetujui: row.syaratDisetujui,
    status: row.status as StatusJamaah,
    statusPerlengkapan: row.statusPerlengkapan || "BELUM_AMBIL",
    tanggalAmbilPerlengkapan: row.tanggalAmbilPerlengkapan ? row.tanggalAmbilPerlengkapan.toISOString() : null,
    catatanPerlengkapan: row.catatanPerlengkapan || null,
    catatanOperasional: row.catatanOperasional || null,
    isKeretaCepat: row.isKeretaCepat ?? undefined,
    isCityTourThoif: row.isCityTourThoif ?? undefined,
    hotelMekkah: row.hotelMekkah,
    hotelMadinah: row.hotelMadinah,
    dokumen: (row.dokumen ?? []).map(dokumenRepo.mapDokumen),
    detailPengambilan: (row.detailPengambilan ?? []).map((dp: any) => ({
      barangId: dp.barangId,
      code: dp.barang?.code,
      name: dp.barang?.name,
      status: dp.status,
      tanggalAmbil: dp.tanggalAmbil ? dp.tanggalAmbil.toISOString() : null,
      petugas: dp.petugas?.includes("#UK:") ? dp.petugas.split("#UK:")[0] : dp.petugas,
      kodeUkuran: dp.petugas?.includes("#UK:") ? dp.petugas.split("#UK:")[1] : undefined,
    })),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}


// ────────────────────────────────────────────────────────────
// Queries
// ────────────────────────────────────────────────────────────

export const jamaahRepo = {
  async findAll(params?: {
    groupId?: string;
    keberangkatanId?: string;
    keberangkatanIds?: string[];
    status?: string;
    search?: string;
    limit?: number;
    offset?: number;
  }) {
    const where: any = {};
    if (params?.groupId) where.groupId = params.groupId;
    if (params?.keberangkatanIds && params.keberangkatanIds.length > 0) {
      where.group = { paketKeberangkatanId: { in: params.keberangkatanIds } };
    } else if (params?.keberangkatanId) {
      where.group = { paketKeberangkatanId: params.keberangkatanId };
    }
    if (params?.status) where.status = params.status;
    if (params?.search) {
      const s = params.search.trim();
      where.OR = [
        { namaLengkap: { contains: s, mode: "insensitive" } },
        { nomorPaspor: { contains: s, mode: "insensitive" } },
        { registrationId: { contains: s, mode: "insensitive" } },
        { nomorPeserta: { contains: s, mode: "insensitive" } },
        { nik: { contains: s, mode: "insensitive" } },
        { group: { kodeRegistrasi: { contains: s, mode: "insensitive" } } },
        { group: { namaGroup: { contains: s, mode: "insensitive" } } },
      ];
    }
    const [rows, total] = await Promise.all([
      prisma.jamaah.findMany({
        where,
        include: { dokumen: true, detailPengambilan: { include: { barang: true } } },
        take: params?.limit,
        skip: params?.offset,
        orderBy: [{ registrationId: "asc" }, { createdAt: "asc" }],
      }),
      prisma.jamaah.count({ where }),
    ]);
    return { data: rows.map(mapJamaah), total };
  },

  async findById(id: string) {
    const row = await prisma.jamaah.findUnique({
      where: { id },
      include: { dokumen: true, detailPengambilan: { include: { barang: true } } },
    });
    return row ? mapJamaah(row) : null;
  },

  async findByRegistrationId(registrationId: string) {
    const row = await prisma.jamaah.findUnique({
      where: { registrationId },
      include: { dokumen: true, detailPengambilan: { include: { barang: true } } },
    });
    return row ? mapJamaah(row) : null;
  },

  async findByUserId(userId: string) {
    const row = await prisma.jamaah.findFirst({
      where: { userId },
      include: { dokumen: true, detailPengambilan: { include: { barang: true } } },
    });
    return row ? mapJamaah(row) : null;
  },

  async findByGroup(groupId: string) {
    const rows = await prisma.jamaah.findMany({
      where: { groupId },
      include: { dokumen: true, detailPengambilan: { include: { barang: true } } },
      orderBy: { nomorPeserta: "asc" },
    });
    return rows.map(mapJamaah);
  },

  async countByStatus() {
    const rows = await prisma.jamaah.groupBy({ by: ["status"], _count: true });
    return Object.fromEntries(rows.map((r: any) => [r.status, r._count]));
  },

  async create(data: Omit<Jamaah, "id" | "createdAt" | "updatedAt" | "dokumen">) {
    const row = await prisma.jamaah.create({
      data: {
        registrationId: data.registrationId,
        groupId: data.groupId,
        nomorPeserta: data.nomorPeserta,
        namaLengkap: data.namaLengkap,
        namaAyah: data.namaAyah,
        jenisKelamin: data.jenisKelamin,
        tempatLahir: data.tempatLahir,
        tanggalLahir: new Date(data.tanggalLahir),
        nik: data.nik,
        nomorPaspor: data.nomorPaspor,
        masaBerlakuPaspor: new Date(data.masaBerlakuPaspor),
        nomorTelepon: data.nomorTelepon,
        email: data.email,
        alamat: data.alamat,
        provinsi: data.provinsi,
        kota: data.kota,
        kecamatan: data.kecamatan,
        kelurahan: data.kelurahan,
        tandaTanganDigital: data.tandaTanganDigital,
        syaratDisetujui: data.syaratDisetujui,
        status: data.status,
        hotelMekkah: data.hotelMekkah,
        hotelMadinah: data.hotelMadinah,
        isKeretaCepat: data.isKeretaCepat,
        isCityTourThoif: data.isCityTourThoif,
      },
      include: { dokumen: true },
    });
    return mapJamaah(row);
  },

  async update(id: string, data: Partial<Jamaah>) {
    const updateData: any = {};
    if (data.namaLengkap !== undefined) updateData.namaLengkap = data.namaLengkap;
    if (data.namaAyah !== undefined) updateData.namaAyah = data.namaAyah;
    if (data.jenisKelamin !== undefined) updateData.jenisKelamin = data.jenisKelamin;
    if (data.tempatLahir !== undefined) updateData.tempatLahir = data.tempatLahir;
    if (data.tanggalLahir !== undefined) updateData.tanggalLahir = new Date(data.tanggalLahir);
    if (data.nik !== undefined) updateData.nik = data.nik;
    if (data.nomorPaspor !== undefined) updateData.nomorPaspor = data.nomorPaspor;
    if (data.masaBerlakuPaspor !== undefined) updateData.masaBerlakuPaspor = new Date(data.masaBerlakuPaspor);
    if (data.nomorTelepon !== undefined) updateData.nomorTelepon = data.nomorTelepon;
    if (data.email !== undefined) updateData.email = data.email;
    if (data.alamat !== undefined) updateData.alamat = data.alamat;
    if (data.provinsi !== undefined) updateData.provinsi = data.provinsi;
    if (data.kota !== undefined) updateData.kota = data.kota;
    if (data.kecamatan !== undefined) updateData.kecamatan = data.kecamatan;
    if (data.kelurahan !== undefined) updateData.kelurahan = data.kelurahan;
    if (data.status !== undefined) updateData.status = data.status;
    if (data.statusPerlengkapan !== undefined) updateData.statusPerlengkapan = data.statusPerlengkapan;
    if (data.tanggalAmbilPerlengkapan !== undefined) {
      updateData.tanggalAmbilPerlengkapan = data.tanggalAmbilPerlengkapan ? new Date(data.tanggalAmbilPerlengkapan) : null;
    }
    if (data.catatanPerlengkapan !== undefined) updateData.catatanPerlengkapan = data.catatanPerlengkapan;
    if (data.catatanOperasional !== undefined) updateData.catatanOperasional = data.catatanOperasional;
    if (data.hotelMekkah !== undefined) updateData.hotelMekkah = data.hotelMekkah;
    if (data.hotelMadinah !== undefined) updateData.hotelMadinah = data.hotelMadinah;
    if (data.isKeretaCepat !== undefined) updateData.isKeretaCepat = data.isKeretaCepat;
    if (data.isCityTourThoif !== undefined) updateData.isCityTourThoif = data.isCityTourThoif;

    const row = await prisma.jamaah.update({ where: { id }, data: updateData, include: { dokumen: true } });

    // Auto-sync Google Drive document names if namaLengkap was updated
    if (data.namaLengkap) {
      import("@/server/services/manifest-drive-sync.service").then(({ syncJamaahDocumentFileNamesToDrive }) => {
        syncJamaahDocumentFileNamesToDrive(id, { newName: data.namaLengkap }).catch((err) => {
          console.warn("[JamaahRepo] Failed to auto-sync Google Drive document filename:", err);
        });
      }).catch(() => {});
    }

    return mapJamaah(row);
  },

  async getDocumentCompletionMatrix(groupId: string) {
    const rows = await prisma.jamaah.findMany({
      where: { groupId },
      include: { dokumen: true },
    });
    return rows.map((j: any) => ({
      jamaahId: j.id,
      namaLengkap: j.namaLengkap,
      dokumen: j.dokumen.map(dokumenRepo.mapDokumen),
    }));
  },

  async getReadiness(jamaahId: string): Promise<JamaahReadinessResult> {
    const jamaah = await prisma.jamaah.findUnique({ where: { id: jamaahId }, include: { dokumen: true } });
    if (!jamaah) throw new Error("Jamaah not found");

    const checks: ReadinessCheckItem[] = [
      { key: "paspor", label: "Paspor", status: docStatus(jamaah.dokumen, "paspor"), detail: "Dokumen wajib" },
      { key: "pas_foto", label: "Pas Foto", status: docStatus(jamaah.dokumen, "pas_foto"), detail: "Dokumen wajib" },
      { key: "vaksin", label: "Vaksin", status: docStatus(jamaah.dokumen, "vaksin"), detail: "Dokumen wajib" },
      { key: "ktp", label: "KTP", status: docStatus(jamaah.dokumen, "ktp"), detail: "Dokumen wajib" },
      { key: "pembayaran", label: "Pembayaran", status: jamaah.status === "lunas" ? "passed" : jamaah.status === "batal" ? "failed" : "warning" },
    ];

    const passed = checks.filter((c: any) => c.status === "passed").length;
    const total = checks.length;
    const score = Math.round((passed / total) * 100);

    let level: ReadinessLevel = "READY";
    if (score < 50) level = "BLOCKED";
    else if (score < 75) level = "INCOMPLETE";
    else if (score < 100) level = "WARNING";

    return { level, checks, passed, total, score };
  },
};

function docStatus(docs: any[], jenis: string): "passed" | "warning" | "failed" | "skipped" {
  const doc = docs.find((d) => d.jenis === jenis);
  if (!doc) return "failed";
  if (doc.status === "verified" || doc.status === "lengkap") return "passed";
  if (doc.status === "rejected") return "failed";
  return "warning";
}
