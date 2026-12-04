import type { OperationalRole } from "@/shared/types";

export type MenuAccessLevel = "manage" | "view" | "none";

export type MenuTableRole =
  | "admin_operasional"
  | "admin_dokumen"
  | "admin_pembayaran"
  | "admin_manifest"
  | "admin_badal"
  | "tour_leader";

export type MenuRoleAccess = Record<MenuTableRole, MenuAccessLevel>;

const ACCESS_RANK: Record<MenuAccessLevel, number> = {
  none: 0,
  view: 1,
  manage: 2,
};

function normalizeMenuRole(role: OperationalRole | undefined | null): MenuTableRole {
  switch (role) {
    case "admin_operasional":
    case "admin_dokumen":
    case "admin_pembayaran":
    case "admin_manifest":
    case "admin_badal":
    case "tour_leader":
      return role;
    case "jamaah":
    default:
      return "tour_leader";
  }
}

export const MENU_ACCESS_TABLE: Record<string, MenuRoleAccess> = {
  "UTAMA-Dashboard": {
    admin_operasional: "manage",
    admin_dokumen: "view",
    admin_pembayaran: "view",
    admin_manifest: "view",
    admin_badal: "view",
    tour_leader: "view",
  },
  "MASTER DATA-Master Data": {
    admin_operasional: "manage",
    admin_dokumen: "view",
    admin_pembayaran: "none",
    admin_manifest: "none",
    admin_badal: "none",
    tour_leader: "none",
  },
  "PAKET UMROH-Paket Umroh": {
    admin_operasional: "manage",
    admin_dokumen: "view",
    admin_pembayaran: "view",
    admin_manifest: "view",
    admin_badal: "none",
    tour_leader: "view",
  },
  "BADAL & WAKAF-Badal Umroh & Wakaf": {
    admin_operasional: "manage",
    admin_dokumen: "none",
    admin_pembayaran: "none",
    admin_manifest: "none",
    admin_badal: "manage",
    tour_leader: "none",
  },
  "JAMAAH-Jamaah": {
    admin_operasional: "manage",
    admin_dokumen: "manage",
    admin_pembayaran: "view",
    admin_manifest: "manage",
    admin_badal: "none",
    tour_leader: "view",
  },
  "PEMBAYARAN-Pembayaran & Keuangan": {
    admin_operasional: "manage",
    admin_dokumen: "none",
    admin_pembayaran: "manage",
    admin_manifest: "view",
    admin_badal: "none",
    tour_leader: "none",
  },
  "MANIFEST-Manifest": {
    admin_operasional: "manage",
    admin_dokumen: "view",
    admin_pembayaran: "view",
    admin_manifest: "manage",
    admin_badal: "none",
    tour_leader: "view",
  },
  "PERLENGKAPAN-Perlengkapan": {
    admin_operasional: "manage",
    admin_dokumen: "none",
    admin_pembayaran: "none",
    admin_manifest: "none",
    admin_badal: "none",
    tour_leader: "view",
  },
  "LAINNYA-Manajemen User": {
    admin_operasional: "none",
    admin_dokumen: "none",
    admin_pembayaran: "none",
    admin_manifest: "none",
    admin_badal: "none",
    tour_leader: "none",
  },
  "LAINNYA-Laporan": {
    admin_operasional: "manage",
    admin_dokumen: "view",
    admin_pembayaran: "view",
    admin_manifest: "view",
    admin_badal: "none",
    tour_leader: "view",
  },
  "LAINNYA-Pengaturan": {
    admin_operasional: "manage",
    admin_dokumen: "view",
    admin_pembayaran: "view",
    admin_manifest: "view",
    admin_badal: "none",
    tour_leader: "none",
  },
  "LAINNYA-Aturan Operasional": {
    admin_operasional: "manage",
    admin_dokumen: "none",
    admin_pembayaran: "view",
    admin_manifest: "none",
    admin_badal: "none",
    tour_leader: "none",
  },
  "LAINNYA-Audit Trail": {
    admin_operasional: "none",
    admin_dokumen: "none",
    admin_pembayaran: "none",
    admin_manifest: "none",
    admin_badal: "none",
    tour_leader: "none",
  },
  "LAINNYA-Kesehatan Sistem": {
    admin_operasional: "none",
    admin_dokumen: "none",
    admin_pembayaran: "none",
    admin_manifest: "none",
    admin_badal: "none",
    tour_leader: "none",
  },
  "LAINNYA-Maintenance": {
    admin_operasional: "none",
    admin_dokumen: "none",
    admin_pembayaran: "none",
    admin_manifest: "none",
    admin_badal: "none",
    tour_leader: "none",
  },
};

const JAMAAH_DOC_ONLY_CHILD_ACCESS: MenuRoleAccess = {
  admin_operasional: "manage",
  admin_dokumen: "manage",
  admin_pembayaran: "none",
  admin_manifest: "manage",
  admin_badal: "none",
  tour_leader: "none",
};

export const MENU_CHILD_ACCESS_TABLE: Record<string, MenuRoleAccess> = {
  "JAMAAH-Jamaah > Dokumen Jamaah": JAMAAH_DOC_ONLY_CHILD_ACCESS,
  "JAMAAH-Jamaah > Review OCR Dokumen": JAMAAH_DOC_ONLY_CHILD_ACCESS,
  "JAMAAH-Jamaah > Generate Surat": JAMAAH_DOC_ONLY_CHILD_ACCESS,
};

/**
 * Menghitung level akses tertinggi untuk kunci menu ("SEKSI-Label")
 * dari gabungan role utama dan secondaryRoles.
 */
export function getMenuAccessLevel(
  key: string,
  role: OperationalRole | undefined | null,
  secondaryRoles?: (OperationalRole | string)[]
): MenuAccessLevel {
  const validSecondary = (secondaryRoles ?? []).filter(Boolean);
  const allRoles = [role, ...validSecondary];
  if (allRoles.includes("super_admin")) return "manage";

  const row = MENU_ACCESS_TABLE[key];
  if (!row) return "none";

  let highest: MenuAccessLevel = "none";
  for (const r of allRoles) {
    const tableRole = normalizeMenuRole(r as OperationalRole | undefined | null);
    const level = row[tableRole] ?? "none";
    if (ACCESS_RANK[level] > ACCESS_RANK[highest]) {
      highest = level;
    }
  }
  return highest;
}

/**
 * Menghitung level akses tertinggi untuk anak menu sidebar dari gabungan
 * role utama dan secondaryRoles.
 */
export function getMenuChildAccessLevel(
  sectionTitle: string,
  parentLabel: string,
  childLabel: string,
  role: OperationalRole | undefined | null,
  secondaryRoles?: (OperationalRole | string)[]
): MenuAccessLevel {
  const validSecondary = (secondaryRoles ?? []).filter(Boolean);
  const allRoles = [role, ...validSecondary];
  if (allRoles.includes("super_admin")) return "manage";

  const parentKey = `${sectionTitle}-${parentLabel}`;
  const parentRow = MENU_ACCESS_TABLE[parentKey];
  if (!parentRow) return "none";

  const childKey = `${parentKey} > ${childLabel}`;
  const childRow = MENU_CHILD_ACCESS_TABLE[childKey];

  let highest: MenuAccessLevel = "none";
  for (const r of allRoles) {
    const tableRole = normalizeMenuRole(r as OperationalRole | undefined | null);
    const parentLevel = parentRow[tableRole] ?? "none";
    const effectiveLevel =
      parentLevel === "none"
        ? "none"
        : childRow
          ? childRow[tableRole] ?? "none"
          : parentLevel;
    if (ACCESS_RANK[effectiveLevel] > ACCESS_RANK[highest]) {
      highest = effectiveLevel;
    }
  }
  return highest;
}
