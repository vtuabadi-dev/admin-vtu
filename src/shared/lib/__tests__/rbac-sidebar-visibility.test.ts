import { describe, it, expect } from "vitest";
import { isSidebarChildVisible, isSidebarItemVisible } from "@/shared/lib/rbac-utils";
import type { OperationalRole } from "@/shared/types";

const ALL_ROLES: OperationalRole[] = [
  "super_admin",
  "admin_operasional",
  "admin_pembayaran",
  "admin_manifest",
  "admin_dokumen",
  "admin_badal",
  "tour_leader",
  "jamaah",
];

// All 15 section+label combinations in adminNav (Sidebar.tsx)
const ADMIN_NAV_ITEMS = [
  { section: "UTAMA", label: "Dashboard", key: "UTAMA-Dashboard" },
  { section: "MASTER DATA", label: "Master Data", key: "MASTER DATA-Master Data" },
  { section: "PAKET UMROH", label: "Paket Umroh", key: "PAKET UMROH-Paket Umroh" },
  { section: "BADAL & WAKAF", label: "Badal Umroh & Wakaf", key: "BADAL & WAKAF-Badal Umroh & Wakaf" },
  { section: "JAMAAH", label: "Jamaah", key: "JAMAAH-Jamaah" },
  { section: "PEMBAYARAN", label: "Pembayaran & Keuangan", key: "PEMBAYARAN-Pembayaran & Keuangan" },
  { section: "MANIFEST", label: "Manifest", key: "MANIFEST-Manifest" },
  { section: "PERLENGKAPAN", label: "Perlengkapan", key: "PERLENGKAPAN-Perlengkapan" },
  { section: "LAINNYA", label: "Manajemen User", key: "LAINNYA-Manajemen User" },
  { section: "LAINNYA", label: "Laporan", key: "LAINNYA-Laporan" },
  { section: "LAINNYA", label: "Pengaturan", key: "LAINNYA-Pengaturan" },
  { section: "LAINNYA", label: "Aturan Operasional", key: "LAINNYA-Aturan Operasional" },
  { section: "LAINNYA", label: "Audit Trail", key: "LAINNYA-Audit Trail" },
  { section: "LAINNYA", label: "Kesehatan Sistem", key: "LAINNYA-Kesehatan Sistem" },
  { section: "LAINNYA", label: "Maintenance", key: "LAINNYA-Maintenance" },
] as const;

const JAMAAH_CHILDREN = [
  "Buku Tamu",
  "Semua Jamaah",
  "Pencarian Jamaah",
  "Histori Paket",
  "Dokumen Jamaah",
  "Review OCR Dokumen",
  "Generate Surat",
] as const;

const JAMAAH_DOC_RESTRICTED_CHILDREN = new Set<string>([
  "Dokumen Jamaah",
  "Review OCR Dokumen",
  "Generate Surat",
]);

/**
 * Baseline visibilitas pada branch main (sebelum Tugas 5, setelah Tugas 3):
 * Hanya "LAINNYA-Manajemen User" yang sudah false untuk semua role selain super_admin.
 */
const BASELINE_ON_MAIN: Record<OperationalRole, Record<string, boolean>> = {
  super_admin: {
    "UTAMA-Dashboard": true,
    "MASTER DATA-Master Data": true,
    "PAKET UMROH-Paket Umroh": true,
    "BADAL & WAKAF-Badal Umroh & Wakaf": true,
    "JAMAAH-Jamaah": true,
    "PEMBAYARAN-Pembayaran & Keuangan": true,
    "MANIFEST-Manifest": true,
    "PERLENGKAPAN-Perlengkapan": true,
    "LAINNYA-Manajemen User": true,
    "LAINNYA-Laporan": true,
    "LAINNYA-Pengaturan": true,
    "LAINNYA-Aturan Operasional": true,
    "LAINNYA-Audit Trail": true,
    "LAINNYA-Kesehatan Sistem": true,
    "LAINNYA-Maintenance": true,
  },
  admin_operasional: {
    "UTAMA-Dashboard": true,
    "MASTER DATA-Master Data": true,
    "PAKET UMROH-Paket Umroh": true,
    "BADAL & WAKAF-Badal Umroh & Wakaf": true,
    "JAMAAH-Jamaah": true,
    "PEMBAYARAN-Pembayaran & Keuangan": true,
    "MANIFEST-Manifest": true,
    "PERLENGKAPAN-Perlengkapan": true,
    "LAINNYA-Manajemen User": false,
    "LAINNYA-Laporan": true,
    "LAINNYA-Pengaturan": true,
    "LAINNYA-Aturan Operasional": true,
    "LAINNYA-Audit Trail": false,
    "LAINNYA-Kesehatan Sistem": false,
    "LAINNYA-Maintenance": false,
  },
  admin_pembayaran: {
    "UTAMA-Dashboard": true,
    "MASTER DATA-Master Data": true,
    "PAKET UMROH-Paket Umroh": true,
    "BADAL & WAKAF-Badal Umroh & Wakaf": true,
    "JAMAAH-Jamaah": true,
    "PEMBAYARAN-Pembayaran & Keuangan": true,
    "MANIFEST-Manifest": true,
    "PERLENGKAPAN-Perlengkapan": true,
    "LAINNYA-Manajemen User": false,
    "LAINNYA-Laporan": true,
    "LAINNYA-Pengaturan": true,
    "LAINNYA-Aturan Operasional": true,
    "LAINNYA-Audit Trail": false,
    "LAINNYA-Kesehatan Sistem": false,
    "LAINNYA-Maintenance": false,
  },
  admin_manifest: {
    "UTAMA-Dashboard": true,
    "MASTER DATA-Master Data": true,
    "PAKET UMROH-Paket Umroh": true,
    "BADAL & WAKAF-Badal Umroh & Wakaf": true,
    "JAMAAH-Jamaah": true,
    "PEMBAYARAN-Pembayaran & Keuangan": true,
    "MANIFEST-Manifest": true,
    "PERLENGKAPAN-Perlengkapan": true,
    "LAINNYA-Manajemen User": false,
    "LAINNYA-Laporan": true,
    "LAINNYA-Pengaturan": true,
    "LAINNYA-Aturan Operasional": true,
    "LAINNYA-Audit Trail": false,
    "LAINNYA-Kesehatan Sistem": false,
    "LAINNYA-Maintenance": false,
  },
  admin_dokumen: {
    "UTAMA-Dashboard": true,
    "MASTER DATA-Master Data": true,
    "PAKET UMROH-Paket Umroh": true,
    "BADAL & WAKAF-Badal Umroh & Wakaf": true,
    "JAMAAH-Jamaah": true,
    "PEMBAYARAN-Pembayaran & Keuangan": true,
    "MANIFEST-Manifest": true,
    "PERLENGKAPAN-Perlengkapan": true,
    "LAINNYA-Manajemen User": false,
    "LAINNYA-Laporan": true,
    "LAINNYA-Pengaturan": true,
    "LAINNYA-Aturan Operasional": true,
    "LAINNYA-Audit Trail": false,
    "LAINNYA-Kesehatan Sistem": false,
    "LAINNYA-Maintenance": false,
  },
  admin_badal: {
    "UTAMA-Dashboard": true,
    "MASTER DATA-Master Data": false,
    "PAKET UMROH-Paket Umroh": false,
    "BADAL & WAKAF-Badal Umroh & Wakaf": true,
    "JAMAAH-Jamaah": false,
    "PEMBAYARAN-Pembayaran & Keuangan": false,
    "MANIFEST-Manifest": false,
    "PERLENGKAPAN-Perlengkapan": false,
    "LAINNYA-Manajemen User": false,
    "LAINNYA-Laporan": false,
    "LAINNYA-Pengaturan": false,
    "LAINNYA-Aturan Operasional": false,
    "LAINNYA-Audit Trail": false,
    "LAINNYA-Kesehatan Sistem": false,
    "LAINNYA-Maintenance": false,
  },
  tour_leader: {
    "UTAMA-Dashboard": true,
    "MASTER DATA-Master Data": false,
    "PAKET UMROH-Paket Umroh": true,
    "BADAL & WAKAF-Badal Umroh & Wakaf": false,
    "JAMAAH-Jamaah": true,
    "PEMBAYARAN-Pembayaran & Keuangan": false,
    "MANIFEST-Manifest": true,
    "PERLENGKAPAN-Perlengkapan": true,
    "LAINNYA-Manajemen User": false,
    "LAINNYA-Laporan": true,
    "LAINNYA-Pengaturan": false,
    "LAINNYA-Aturan Operasional": false,
    "LAINNYA-Audit Trail": false,
    "LAINNYA-Kesehatan Sistem": false,
    "LAINNYA-Maintenance": false,
  },
  jamaah: {
    "UTAMA-Dashboard": true,
    "MASTER DATA-Master Data": false,
    "PAKET UMROH-Paket Umroh": true,
    "BADAL & WAKAF-Badal Umroh & Wakaf": false,
    "JAMAAH-Jamaah": true,
    "PEMBAYARAN-Pembayaran & Keuangan": false,
    "MANIFEST-Manifest": true,
    "PERLENGKAPAN-Perlengkapan": true,
    "LAINNYA-Manajemen User": false,
    "LAINNYA-Laporan": true,
    "LAINNYA-Pengaturan": false,
    "LAINNYA-Aturan Operasional": false,
    "LAINNYA-Audit Trail": false,
    "LAINNYA-Kesehatan Sistem": false,
    "LAINNYA-Maintenance": false,
  },
};

/**
 * Nilai yang diharapkan setelah Tugas 5:
 * Hanya sel yang disebut pada butir 4 berubah dari BASELINE_ON_MAIN.
 */
const EXPECTED_VISIBILITY: Record<OperationalRole, Record<string, boolean>> = {
  ...BASELINE_ON_MAIN,
  admin_pembayaran: {
    ...BASELINE_ON_MAIN.admin_pembayaran,
    "MASTER DATA-Master Data": false, // Tugas 5 butir 4: PEMB true -> false
    "BADAL & WAKAF-Badal Umroh & Wakaf": false, // Tugas 5 butir 4: PEMB true -> false
    "PERLENGKAPAN-Perlengkapan": false, // Tugas 5 butir 4: PEMB true -> false
  },
  admin_manifest: {
    ...BASELINE_ON_MAIN.admin_manifest,
    "MASTER DATA-Master Data": false, // Tugas 5 butir 4: MAN true -> false
    "BADAL & WAKAF-Badal Umroh & Wakaf": false, // Tugas 5 butir 4: MAN true -> false
    "PERLENGKAPAN-Perlengkapan": false, // Tugas 5 butir 4: MAN true -> false
    "LAINNYA-Aturan Operasional": false, // Tugas 5 butir 4: MAN true -> false
  },
  admin_dokumen: {
    ...BASELINE_ON_MAIN.admin_dokumen,
    "BADAL & WAKAF-Badal Umroh & Wakaf": false, // Tugas 5 butir 4: DOK true -> false
    "PEMBAYARAN-Pembayaran & Keuangan": false, // Tugas 5 butir 4: DOK true -> false
    "PERLENGKAPAN-Perlengkapan": false, // Tugas 5 butir 4: DOK true -> false
    "LAINNYA-Aturan Operasional": false, // Tugas 5 butir 4: DOK true -> false
  },
};

describe("RBAC Sidebar Visibility Matrix Suite (Tugas 5 - Menu Access Table)", () => {
  describe("1) super_admin visibility", () => {
    it("super_admin views all 15 items and all Jamaah children", () => {
      for (const item of ADMIN_NAV_ITEMS) {
        expect(isSidebarItemVisible("super_admin", item.section, item.label)).toBe(true);
      }
      for (const child of JAMAAH_CHILDREN) {
        expect(isSidebarChildVisible("super_admin", "JAMAAH", "Jamaah", child)).toBe(true);
      }
    });
  });

  describe("2) Full 8-role x 15-key parent menu matrix", () => {
    for (const role of ALL_ROLES) {
      describe(`Role: ${role}`, () => {
        for (const item of ADMIN_NAV_ITEMS) {
          it(`'${item.key}' matches expected Tugas 5 visibility`, () => {
            const expected = EXPECTED_VISIBILITY[role][item.key];
            expect(isSidebarItemVisible(role, item.section, item.label)).toBe(expected);
          });
        }
      });
    }

    it("undefined role is treated identically to tour_leader", () => {
      for (const item of ADMIN_NAV_ITEMS) {
        expect(isSidebarItemVisible(undefined, item.section, item.label)).toBe(
          EXPECTED_VISIBILITY.tour_leader[item.key]
        );
      }
    });
  });

  describe("3) Jamaah child items visibility (Dokumen Jamaah, Review OCR Dokumen, Generate Surat)", () => {
    const allowedDocChildRoles = new Set<OperationalRole>([
      "super_admin",
      "admin_operasional",
      "admin_dokumen",
      "admin_manifest",
    ]);

    for (const role of ALL_ROLES) {
      it(`role ${role} sees only authorized Jamaah children`, () => {
        const parentVisible = EXPECTED_VISIBILITY[role]["JAMAAH-Jamaah"];
        for (const child of JAMAAH_CHILDREN) {
          const expectedChild = !parentVisible
            ? false
            : JAMAAH_DOC_RESTRICTED_CHILDREN.has(child)
              ? allowedDocChildRoles.has(role)
              : true;
          expect(
            isSidebarChildVisible(role, "JAMAAH", "Jamaah", child),
            `Unexpected child visibility for ${role} -> ${child}`
          ).toBe(expectedChild);
        }
      });
    }
  });

  describe("4) Combined primary + secondaryRoles visibility (highest access wins)", () => {
    it("admin_pembayaran + secondary admin_manifest sees Jamaah (incl. doc children) and Manifest, but hides Master Data, Badal & Wakaf, and Perlengkapan", () => {
      const secondary: OperationalRole[] = ["admin_manifest"];
      expect(isSidebarItemVisible("admin_pembayaran", "JAMAAH", "Jamaah", secondary)).toBe(true);
      expect(isSidebarItemVisible("admin_pembayaran", "MANIFEST", "Manifest", secondary)).toBe(true);
      expect(isSidebarItemVisible("admin_pembayaran", "PEMBAYARAN", "Pembayaran & Keuangan", secondary)).toBe(true);

      // Anak menu dokumen/OCR/surat ikut tampil karena role tambahan admin_manifest
      expect(isSidebarChildVisible("admin_pembayaran", "JAMAAH", "Jamaah", "Dokumen Jamaah", secondary)).toBe(true);
      expect(isSidebarChildVisible("admin_pembayaran", "JAMAAH", "Jamaah", "Review OCR Dokumen", secondary)).toBe(true);
      expect(isSidebarChildVisible("admin_pembayaran", "JAMAAH", "Jamaah", "Generate Surat", secondary)).toBe(true);

      // Menu yang tetap false untuk keduanya
      expect(isSidebarItemVisible("admin_pembayaran", "MASTER DATA", "Master Data", secondary)).toBe(false);
      expect(isSidebarItemVisible("admin_pembayaran", "BADAL & WAKAF", "Badal Umroh & Wakaf", secondary)).toBe(false);
      expect(isSidebarItemVisible("admin_pembayaran", "PERLENGKAPAN", "Perlengkapan", secondary)).toBe(false);
    });
  });

  describe("5) Exact visibility diff between main and feat/menu-access-table", () => {
    it("matches Requirement 4 diff cell-for-cell and logs the diff", () => {
      const actualDiffs: string[] = [];

      for (const role of ALL_ROLES) {
        for (const item of ADMIN_NAV_ITEMS) {
          const before = BASELINE_ON_MAIN[role][item.key];
          const after = isSidebarItemVisible(role, item.section, item.label);
          if (before !== after) {
            actualDiffs.push(`${role} | ${item.key}: ${before} -> ${after}`);
          }
        }
        // Pada main, child menu tidak disaring per child (semua child tampil selama parent JAMAAH-Jamaah tampil)
        for (const child of JAMAAH_CHILDREN) {
          const beforeChild = BASELINE_ON_MAIN[role]["JAMAAH-Jamaah"];
          const afterChild = isSidebarChildVisible(role, "JAMAAH", "Jamaah", child);
          if (beforeChild !== afterChild) {
            actualDiffs.push(`${role} | JAMAAH-Jamaah > ${child}: ${beforeChild} -> ${afterChild}`);
          }
        }
      }

      const expectedDiffs = [
        // admin_pembayaran: Master Data, Badal & Wakaf, Perlengkapan (true -> false) + 3 anak dokumen Jamaah
        "admin_pembayaran | MASTER DATA-Master Data: true -> false",
        "admin_pembayaran | BADAL & WAKAF-Badal Umroh & Wakaf: true -> false",
        "admin_pembayaran | PERLENGKAPAN-Perlengkapan: true -> false",
        "admin_pembayaran | JAMAAH-Jamaah > Dokumen Jamaah: true -> false",
        "admin_pembayaran | JAMAAH-Jamaah > Review OCR Dokumen: true -> false",
        "admin_pembayaran | JAMAAH-Jamaah > Generate Surat: true -> false",
        // admin_manifest: Master Data, Badal & Wakaf, Perlengkapan, Aturan Operasional (true -> false)
        "admin_manifest | MASTER DATA-Master Data: true -> false",
        "admin_manifest | BADAL & WAKAF-Badal Umroh & Wakaf: true -> false",
        "admin_manifest | PERLENGKAPAN-Perlengkapan: true -> false",
        "admin_manifest | LAINNYA-Aturan Operasional: true -> false",
        // admin_dokumen: Badal & Wakaf, Pembayaran & Keuangan, Perlengkapan, Aturan Operasional (true -> false)
        "admin_dokumen | BADAL & WAKAF-Badal Umroh & Wakaf: true -> false",
        "admin_dokumen | PEMBAYARAN-Pembayaran & Keuangan: true -> false",
        "admin_dokumen | PERLENGKAPAN-Perlengkapan: true -> false",
        "admin_dokumen | LAINNYA-Aturan Operasional: true -> false",
        // tour_leader & jamaah: 3 anak dokumen Jamaah (true -> false)
        "tour_leader | JAMAAH-Jamaah > Dokumen Jamaah: true -> false",
        "tour_leader | JAMAAH-Jamaah > Review OCR Dokumen: true -> false",
        "tour_leader | JAMAAH-Jamaah > Generate Surat: true -> false",
        "jamaah | JAMAAH-Jamaah > Dokumen Jamaah: true -> false",
        "jamaah | JAMAAH-Jamaah > Review OCR Dokumen: true -> false",
        "jamaah | JAMAAH-Jamaah > Generate Surat: true -> false",
      ];

      console.log("[Tugas 5 Visibility Diff main -> feat/menu-access-table]\n" + actualDiffs.join("\n"));
      expect(actualDiffs).toEqual(expectedDiffs);
    });
  });
});
