import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE } from "./route";

const { auth, docs, trash, audit } = vi.hoisted(() => ({
  auth: vi.fn(),
  docs: { findUnique: vi.fn(), findMany: vi.fn(), delete: vi.fn() },
  trash: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("@/server/auth", () => ({ auth }));
vi.mock("@/server/db/client", () => ({ prisma: { dokumenItem: docs } }));
vi.mock("@/server/repositories/audit.repository", () => ({ auditRepo: { create: audit } }));
vi.mock("@/server/repositories/document-upload-lock", () => ({
  withDocumentUploadLock: (
    _jamaahId: string,
    _jenis: string,
    operation: (tx: { dokumenItem: typeof docs }) => Promise<unknown>,
  ) => operation({ dokumenItem: docs }),
}));
vi.mock("@/server/storage/google-drive", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/server/storage/google-drive")>(),
  trashDocumentDriveFile: trash,
}));

const uploadedAt = new Date("2026-12-12T01:00:00Z");
const doc = {
  id: "doc",
  jamaahId: "jamaah",
  jenis: "paspor",
  uploadedAt,
  fileUrl: "/api/storage/download?id=page-one",
  endorsementFileUrl: "/api/storage/download?id=page-two",
};

function remove(version = uploadedAt.toISOString()) {
  const url = new URL("http://localhost/api/dokumen/doc");
  url.searchParams.set("uploadedAt", version);
  return DELETE(new Request(url, { method: "DELETE" }), { params: { id: doc.id } });
}

describe("DELETE document upload", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    auth.mockResolvedValue({ user: { id: "admin", role: "admin_dokumen" } });
    docs.findUnique.mockResolvedValue(doc);
    docs.findMany.mockResolvedValue([]);
    audit.mockResolvedValue(undefined);
  });

  it.each(["admin_dokumen", "admin_manifest", "admin_operasional", "super_admin"])(
    "lets %s remove both passport pages",
    async (role) => {
      auth.mockResolvedValue({ user: { id: "admin", role } });
      expect((await remove()).status).toBe(200);
      expect(trash.mock.calls).toEqual([["page-one"], ["page-two"]]);
      expect(docs.delete).toHaveBeenCalledWith({ where: { id: doc.id } });
    }
  );

  it("denies a user who cannot upload documents", async () => {
    auth.mockResolvedValue({ user: { id: "admin", role: "admin_pembayaran" } });
    expect((await remove()).status).toBe(403);
    expect(trash).not.toHaveBeenCalled();
  });

  it("protects newer uploads against stale delete requests", async () => {
    expect((await remove("2026-12-11T01:00:00.000Z")).status).toBe(409);
    expect(trash).not.toHaveBeenCalled();
    expect(docs.delete).not.toHaveBeenCalled();
  });

  it("keeps Drive files still referenced by another document", async () => {
    docs.findMany.mockResolvedValue([{ fileUrl: "https://drive.google.com/file/d/page-one/view" }]);
    expect((await remove()).status).toBe(200);
    expect(trash.mock.calls).toEqual([["page-two"]]);
  });

  it("keeps the document record if Drive rejects the operation", async () => {
    trash.mockRejectedValueOnce(new Error("Drive unavailable"));
    expect((await remove()).status).toBe(500);
    expect(docs.delete).not.toHaveBeenCalled();
  });
});
