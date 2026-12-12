import { beforeEach, describe, expect, it, vi } from "vitest";

const { findUniqueMock, deleteManyMock } = vi.hoisted(() => ({
  findUniqueMock: vi.fn(),
  deleteManyMock: vi.fn(),
}));

vi.mock("@/server/db/client", () => ({
  prisma: {
    operationalDocument: {
      findUnique: findUniqueMock,
      deleteMany: deleteManyMock,
    },
  },
}));

import { operationalDocumentRepo } from "../operational-document.repository";

function makeRow(overrides: Record<string, unknown> = {}) {
  const now = new Date("2026-12-01T00:00:00.000Z");
  return {
    id: "doc-1",
    type: "TERMS_CONDITIONS",
    title: "Syarat dan Kondisi Umroh",
    version: "26.1",
    content: "<p>Isi</p>",
    status: "DRAFT",
    effectiveDate: null,
    createdBy: "sa-1",
    updatedBy: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe("operationalDocumentRepo.delete", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("throws ACTIVE_DOCUMENT_CANNOT_BE_DELETED when initially ACTIVE", async () => {
    findUniqueMock.mockResolvedValueOnce(makeRow({ status: "ACTIVE" }));

    await expect(operationalDocumentRepo.delete("doc-1")).rejects.toThrow("ACTIVE_DOCUMENT_CANNOT_BE_DELETED");
    expect(deleteManyMock).not.toHaveBeenCalled();
  });

  it("returns deleted document when atomic deleteMany deletes 1 row", async () => {
    const draftRow = makeRow({ status: "DRAFT" });
    findUniqueMock.mockResolvedValueOnce(draftRow);
    deleteManyMock.mockResolvedValueOnce({ count: 1 });

    const deleted = await operationalDocumentRepo.delete("doc-1");

    expect(deleteManyMock).toHaveBeenCalledWith({
      where: { id: "doc-1", status: { not: "ACTIVE" } },
    });
    expect(deleted).toMatchObject({ id: "doc-1", status: "DRAFT" });
    expect(findUniqueMock).toHaveBeenCalledTimes(1);
  });

  it("throws ACTIVE_DOCUMENT_CANNOT_BE_DELETED if DRAFT becomes ACTIVE before deleteMany (count: 0)", async () => {
    findUniqueMock
      .mockResolvedValueOnce(makeRow({ status: "DRAFT" }))
      .mockResolvedValueOnce(makeRow({ status: "ACTIVE" }));
    deleteManyMock.mockResolvedValueOnce({ count: 0 });

    await expect(operationalDocumentRepo.delete("doc-1")).rejects.toThrow("ACTIVE_DOCUMENT_CANNOT_BE_DELETED");
    expect(deleteManyMock).toHaveBeenCalledWith({
      where: { id: "doc-1", status: { not: "ACTIVE" } },
    });
    expect(findUniqueMock).toHaveBeenCalledTimes(2);
  });

  it("returns null when document disappears before deleteMany (count: 0)", async () => {
    findUniqueMock
      .mockResolvedValueOnce(makeRow({ status: "DRAFT" }))
      .mockResolvedValueOnce(null);
    deleteManyMock.mockResolvedValueOnce({ count: 0 });

    const result = await operationalDocumentRepo.delete("doc-1");

    expect(result).toBeNull();
    expect(findUniqueMock).toHaveBeenCalledTimes(2);
  });

  it("throws DOCUMENT_DELETE_CONFLICT when deleteMany returns 0 and document still exists with non-ACTIVE status", async () => {
    findUniqueMock
      .mockResolvedValueOnce(makeRow({ status: "DRAFT" }))
      .mockResolvedValueOnce(makeRow({ status: "ARCHIVED" }));
    deleteManyMock.mockResolvedValueOnce({ count: 0 });

    await expect(operationalDocumentRepo.delete("doc-1")).rejects.toThrow("DOCUMENT_DELETE_CONFLICT");
    expect(findUniqueMock).toHaveBeenCalledTimes(2);
  });
});

