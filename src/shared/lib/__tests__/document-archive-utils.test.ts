import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Keberangkatan } from "@/shared/types";
import {
  partitionDocumentPackages,
  getArchivePackageStatus,
  filterArchivePackages,
  mergeJamaahById,
} from "../document-archive-utils";

function makePkg(overrides: Partial<Keberangkatan> & { id: string }): Keberangkatan {
  return {
    kode: `PKG-${overrides.id}`,
    paketUmrohId: "p-1",
    namaPaket: `Paket ${overrides.id}`,
    hargaPaket: 30_000_000,
    maskapai: "GARUDA",
    hotelMekkah: "Makkah Hotel",
    hotelMadinah: "Madinah Hotel",
    kuota: 45,
    terisi: 10,
    tanggalBerangkat: "2027-01-10T00:00:00.000Z",
    tanggalPulang: "2027-01-22T00:00:00.000Z",
    nomorPenerbangan: "GA-980",
    status: "AVAILABLE",
    jamaahIds: [],
    ...overrides,
  };
}

describe("document-archive-utils", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T10:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("partitions upcoming packages vs in-progress and returned archive packages accurately", () => {
    const upcomingNear = makePkg({
      id: "up-near",
      tanggalBerangkat: "2026-12-20T00:00:00.000Z",
      tanggalPulang: "2026-12-30T00:00:00.000Z",
    });
    const upcomingFar = makePkg({
      id: "up-far",
      tanggalBerangkat: "2027-01-15T00:00:00.000Z",
      tanggalPulang: "2027-01-27T00:00:00.000Z",
    });
    const inProgress = makePkg({
      id: "in-prog",
      tanggalBerangkat: "2026-12-14T00:00:00.000Z",
      tanggalPulang: "2026-12-29T00:00:00.000Z",
      status: "departed",
    });
    const returnedRecent = makePkg({
      id: "ret-recent",
      tanggalBerangkat: "2026-12-01T00:00:00.000Z",
      tanggalPulang: "2026-12-10T00:00:00.000Z",
    });
    const returnedOld = makePkg({
      id: "ret-old",
      tanggalBerangkat: "2026-11-01T00:00:00.000Z",
      tanggalPulang: "2026-11-12T00:00:00.000Z",
      status: "completed",
    });

    const result = partitionDocumentPackages([
      upcomingFar,
      returnedOld,
      inProgress,
      upcomingNear,
      returnedRecent,
    ]);

    expect(result.upcoming.map((p) => p.id)).toEqual(["up-near", "up-far"]);
    expect(result.inProgress.map((p) => p.id)).toEqual(["in-prog"]);
    expect(result.returned.map((p) => p.id)).toEqual(["ret-recent", "ret-old"]);
    expect(result.archive.map((p) => p.id)).toEqual(["in-prog", "ret-recent", "ret-old"]);

    expect(getArchivePackageStatus(inProgress)).toEqual({
      status: "in_progress",
      label: "Sedang Berangkat",
    });
    expect(getArchivePackageStatus(returnedRecent)).toEqual({
      status: "returned",
      label: "Sudah Pulang",
    });

    expect(filterArchivePackages(result, "all").map((p) => p.id)).toEqual([
      "in-prog",
      "ret-recent",
      "ret-old",
    ]);
    expect(filterArchivePackages(result, "in_progress").map((p) => p.id)).toEqual(["in-prog"]);
    expect(filterArchivePackages(result, "returned").map((p) => p.id)).toEqual([
      "ret-recent",
      "ret-old",
    ]);
  });

  it("merges jamaah by id without removing jamaah from other packages", () => {
    const existing = [
      { id: "j-1", namaLengkap: "LAMA" },
      { id: "j-other", namaLengkap: "PAKET LAIN" },
    ];
    const incoming = [
      { id: "j-1", namaLengkap: "TERBARU" },
      { id: "j-2", namaLengkap: "BARU" },
    ];

    expect(mergeJamaahById(existing, incoming)).toEqual([
      { id: "j-1", namaLengkap: "TERBARU" },
      { id: "j-other", namaLengkap: "PAKET LAIN" },
      { id: "j-2", namaLengkap: "BARU" },
    ]);
  });
});
