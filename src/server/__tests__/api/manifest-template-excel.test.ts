import { describe, it, expect, vi, beforeEach } from "vitest";
import ExcelJS from "exceljs";

const mockAuth = vi.fn();
vi.mock("@/server/auth", () => ({
  auth: () => mockAuth(),
}));

const mockMasterHotelFindMany = vi.fn();
const mockKeberangkatanFindUnique = vi.fn();
const mockKeberangkatanFindMany = vi.fn();
const mockRegistrationGroupFindMany = vi.fn();

vi.mock("@/server/db", () => ({
  prisma: {
    masterHotel: { findMany: (...args: any[]) => mockMasterHotelFindMany(...args) },
    keberangkatan: {
      findUnique: (...args: any[]) => mockKeberangkatanFindUnique(...args),
      findMany: (...args: any[]) => mockKeberangkatanFindMany(...args),
    },
    registrationGroup: { findMany: (...args: any[]) => mockRegistrationGroupFindMany(...args) },
  },
}));

import { GET } from "@/app/api/manifests/template-excel/route";

describe("GET /api/manifests/template-excel (Manifest Template & Export Suite)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({
      user: { id: "user-test", role: "super_admin", email: "admin@vtu.id" },
    });
    mockMasterHotelFindMany.mockResolvedValue([
      { id: "h-1", name: "Safwah Tower", city: { name: "Makkah" } },
      { id: "h-2", name: "Durrat Al Eiman", city: { name: "Madinah" } },
    ]);
  });

  it("returns 401 when request is unauthenticated", async () => {
    mockAuth.mockResolvedValue(null);
    const req = new Request("http://localhost/api/manifests/template-excel");
    const res = await GET(req);

    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.success).toBe(false);
  });

  it("returns default sample template (FARHAH KAMILAH) when paketId is not provided", async () => {
    const req = new Request("http://localhost/api/manifests/template-excel");
    const res = await GET(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("spreadsheetml.sheet");
    expect(res.headers.get("Content-Disposition")).toContain('filename="Template_Manifest_Jamaah_VTU.xlsx"');

    const arrayBuffer = await res.arrayBuffer();
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(arrayBuffer);

    const sheet = workbook.getWorksheet("Manifest Jamaah");
    expect(sheet).toBeDefined();

    // Row 2 is the first sample row
    const row2 = sheet!.getRow(2);
    expect(row2.getCell(6).value).toBe("FARHAH KAMILAH");
  });

  it("attaches real jamaah names and data when valid paketId is provided", async () => {
    const mockPkg = {
      id: "pkg-turkiye-001",
      kode: "#2027_13H_TUR_JKT_SV_JAN02",
      namaPaket: "UMROH PLUS TURKIYE 13 H JKT",
      tanggalBerangkat: new Date("2027-01-02"),
      parentKeberangkatanId: null,
      splitReason: null,
      promoLabel: null,
      include: ["City Tour Thoif", "Makan 3x Sehari (Full Board / FB)"],
      hotelMekkah: "Safwah Tower",
      hotelMadinah: "Durrat Al Eiman",
    };

    mockKeberangkatanFindUnique.mockResolvedValue(mockPkg);
    mockKeberangkatanFindMany.mockResolvedValue([mockPkg]);

    const mockGroups = [
      {
        id: "grp-1",
        kodeRegistrasi: "GRP-2027-0001",
        namaGroup: "4 PAX QUAD 23/11/2026",
        ketuaGroupId: "jam-1",
        paketKeberangkatanId: "pkg-turkiye-001",
        totalPembayaran: 100000000,
        createdAt: new Date("2026-11-23"),
        packageEntryTime: new Date("2026-11-23"),
        invoices: [],
        pembayaran: [],
        anggota: [
          {
            id: "jam-1",
            registrationId: "GRP-2027-0001-1",
            nomorPeserta: "001",
            namaLengkap: "MUHAMMAD ILHAM",
            jenisKelamin: "L",
            tempatLahir: "JAKARTA",
            tanggalLahir: new Date("1988-05-15"),
            nik: "3171011505880001",
            nomorPaspor: "X1234567",
            status: "registered",
            createdAt: new Date("2026-11-23"),
            dokumen: [
              {
                jenis: "paspor",
                manualData: {
                  namaLengkap: "MUHAMMAD ILHAM AL-FASIH",
                  nomorPaspor: "X1234567",
                  tanggalTerbitPaspor: "10/01/2022",
                  tanggalKadaluarsa: "10/01/2032",
                  kotaPaspor: "JAKARTA SELATAN",
                },
              },
            ],
          },
          {
            id: "jam-2",
            registrationId: "GRP-2027-0001-2",
            nomorPeserta: "002",
            namaLengkap: "SITI NURHALIZA",
            jenisKelamin: "P",
            tempatLahir: "BANDUNG",
            tanggalLahir: new Date("1992-08-20"),
            nik: "3273012008920002",
            nomorPaspor: "X7654321",
            status: "registered",
            createdAt: new Date("2026-11-23"),
            dokumen: [],
          },
        ],
      },
    ];

    mockRegistrationGroupFindMany.mockResolvedValue(mockGroups);

    const req = new Request(
      "http://localhost/api/manifests/template-excel?paketId=pkg-turkiye-001&template=true"
    );
    const res = await GET(req);

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toContain(
      'filename="Template_Manifest__2027_13H_TUR_JKT_SV_JAN02_2027-01-02.xlsx"'
    );

    const arrayBuffer = await res.arrayBuffer();
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(arrayBuffer);

    const sheet = workbook.getWorksheet("Manifest Jamaah");
    expect(sheet).toBeDefined();

    // Row 2 is Jamaah 1 (with SOT Name from Passport Manual Data)
    const row2 = sheet!.getRow(2);
    expect(row2.getCell(1).value).toContain("4 PAX QUAD 23/11/2026");
    expect(row2.getCell(2).value).toBe(1);
    expect(row2.getCell(3).value).toBe("GRP-2027-0001-1");
    expect(row2.getCell(6).value).toBe("MUHAMMAD ILHAM AL-FASIH"); // SOT Name from Passport
    expect(row2.getCell(7).value).toBe("X1234567");

    // Row 3 is Jamaah 2
    const row3 = sheet!.getRow(3);
    expect(row3.getCell(2).value).toBe(2);
    expect(row3.getCell(3).value).toBe("GRP-2027-0001-2");
    expect(row3.getCell(6).value).toBe("SITI NURHALIZA");
  });

  it("safely falls back to sample rows if paketId has 0 registered members", async () => {
    const mockPkg = {
      id: "pkg-empty-001",
      kode: "#EMPTY_PKG",
      namaPaket: "PAKET KOSONG",
      tanggalBerangkat: new Date("2027-01-01"),
      parentKeberangkatanId: null,
      splitReason: null,
      promoLabel: null,
    };

    mockKeberangkatanFindUnique.mockResolvedValue(mockPkg);
    mockKeberangkatanFindMany.mockResolvedValue([mockPkg]);
    mockRegistrationGroupFindMany.mockResolvedValue([]);

    const req = new Request("http://localhost/api/manifests/template-excel?paketId=pkg-empty-001");
    const res = await GET(req);

    expect(res.status).toBe(200);

    const arrayBuffer = await res.arrayBuffer();
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(arrayBuffer);

    const sheet = workbook.getWorksheet("Manifest Jamaah");
    expect(sheet).toBeDefined();
    // Falls back to sample rows cleanly
    const row2 = sheet!.getRow(2);
    expect(row2.getCell(6).value).toBe("FARHAH KAMILAH");
  });
});
