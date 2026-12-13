import { beforeEach, describe, expect, it, vi } from "vitest";
import { dokumenRepo } from "../dokumen.repository";

const { docs, jamaah, manifest } = vi.hoisted(() => ({
  docs: { findUniqueOrThrow: vi.fn(), update: vi.fn() },
  jamaah: { findUnique: vi.fn(), update: vi.fn() },
  manifest: { updateMany: vi.fn() },
}));

vi.mock("@/server/db/client", () => ({
  prisma: { dokumenItem: docs, jamaah, manifestRow: manifest },
}));
vi.mock("@/server/services/manifest-drive-sync.service", () => ({
  syncJamaahDocumentFileNamesToDrive: vi.fn().mockResolvedValue(undefined),
}));

describe("Passport endorsement name precedence", () => {
  const doc = {
    id: "paspor",
    jenis: "paspor",
    jamaahId: "member",
    endorsementFileUrl: "/api/storage/download?id=second-page",
    endorsementName: "NAMA ENDORSEMENT",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    docs.findUniqueOrThrow.mockResolvedValue(doc);
    docs.update.mockImplementation(async ({ data }) => ({ ...doc, ...data }));
    jamaah.findUnique.mockResolvedValue({ dokumen: [doc] });
    jamaah.update.mockResolvedValue(undefined);
    manifest.updateMany.mockResolvedValue(undefined);
  });

  it("keeps the endorsement name when OCR runs again on page one", async () => {
    const saved = await dokumenRepo.saveOcrResult(doc.id, {
      namaLengkap: "NAMA HALAMAN SATU",
      nomorPaspor: "A1234567",
      confidence: 0.9,
    });

    expect(saved.ocrData).toMatchObject({ namaLengkap: doc.endorsementName, nomorPaspor: "A1234567" });
    expect(jamaah.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ namaLengkap: doc.endorsementName }),
    }));
    expect(manifest.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ namaLengkap: doc.endorsementName }),
    }));
  });

  it("does not use the page-one name while the endorsement name is unreadable", async () => {
    docs.findUniqueOrThrow.mockResolvedValue({ ...doc, endorsementName: null });
    const saved = await dokumenRepo.saveManualOcrData(doc.id, { namaLengkap: "NAMA HALAMAN SATU" });

    expect(saved.manualData).not.toHaveProperty("namaLengkap");
    expect(jamaah.update).not.toHaveBeenCalled();
  });
});
