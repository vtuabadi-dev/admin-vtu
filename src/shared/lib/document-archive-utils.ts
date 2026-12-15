import type { Keberangkatan } from "@/shared/types";
import {
  isPackageArchived,
  isPackageInProgress,
  isPackageUpcoming,
  type PackageLifecycleDates,
} from "./package-lifecycle";

export type ArchivePackageFilter = "all" | "in_progress" | "returned";
export type ArchivePackageLifecycleStatus = "in_progress" | "returned";

function getDepartureTime(pkg: PackageLifecycleDates): number {
  if (!pkg.tanggalBerangkat) return 0;
  const ms = new Date(pkg.tanggalBerangkat).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

/**
 * Memisahkan daftar paket menjadi paket akan berangkat (Rekap Dokumen)
 * dan paket yang sedang berangkat atau sudah pulang (Arsip Dokumen).
 */
export function partitionDocumentPackages(packages: Keberangkatan[]) {
  const upcoming = packages
    .filter((pkg) => isPackageUpcoming(pkg))
    .sort((a, b) => getDepartureTime(a) - getDepartureTime(b));

  const inProgress = packages
    .filter((pkg) => !isPackageArchived(pkg) && isPackageInProgress(pkg))
    .sort((a, b) => getDepartureTime(b) - getDepartureTime(a));

  const returned = packages
    .filter((pkg) => isPackageArchived(pkg))
    .sort((a, b) => getDepartureTime(b) - getDepartureTime(a));

  const archive = [...inProgress, ...returned].sort(
    (a, b) => getDepartureTime(b) - getDepartureTime(a)
  );

  return { upcoming, archive, inProgress, returned };
}

/**
 * Mengembalikan status perjalanan paket untuk tampilan Arsip Dokumen.
 */
export function getArchivePackageStatus(pkg: PackageLifecycleDates): {
  status: ArchivePackageLifecycleStatus;
  label: "Sedang Berangkat" | "Sudah Pulang";
} {
  if (isPackageArchived(pkg)) {
    return { status: "returned", label: "Sudah Pulang" };
  }
  return { status: "in_progress", label: "Sedang Berangkat" };
}

/**
 * Menyaring paket arsip berdasarkan filter status perjalanan.
 */
export function filterArchivePackages(
  partition: ReturnType<typeof partitionDocumentPackages>,
  filter: ArchivePackageFilter
): Keberangkatan[] {
  if (filter === "in_progress") return partition.inProgress;
  if (filter === "returned") return partition.returned;
  return partition.archive;
}

/**
 * Menggabungkan item jamaah berdasarkan id tanpa menghapus entri paket lain di store.
 */
export function mergeJamaahById<T extends { id: string }>(existing: T[], incoming: T[]): T[] {
  if (incoming.length === 0) return existing;
  const incomingMap = new Map(incoming.map((item) => [item.id, item]));
  const merged = existing.map((item) => incomingMap.get(item.id) ?? item);
  const existingIds = new Set(existing.map((item) => item.id));
  for (const item of incoming) {
    if (!existingIds.has(item.id)) {
      merged.push(item);
    }
  }
  return merged;
}
