import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AturanOperasionalPage from "../page";

const { authMock, repoMock } = vi.hoisted(() => ({
  authMock: vi.fn(),
  repoMock: {
    findById: vi.fn(),
    update: vi.fn(),
    activateVersion: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock("@/server/auth", () => ({
  auth: authMock,
}));

vi.mock("@/server/repositories/operational-document.repository", () => ({
  operationalDocumentRepo: repoMock,
}));

vi.mock("@/shared/components/RichTextEditor", () => ({
  RichTextEditor: ({ value, onChange }: { value: string; onChange: (val: string) => void }) => (
    <textarea data-testid="rich-text-editor" value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));

import { DELETE } from "@/app/api/admin/operational-documents/[id]/route";

describe("Aturan Operasional — Delete Version API & UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe("DELETE /api/admin/operational-documents/[id]", () => {
    it("returns 401 when unauthenticated", async () => {
      authMock.mockResolvedValue(null);
      const req = new NextRequest("http://localhost/api/admin/operational-documents/doc-1", {
        method: "DELETE",
      });

      const res = await DELETE(req, { params: { id: "doc-1" } });
      expect(res.status).toBe(401);
      expect(repoMock.delete).not.toHaveBeenCalled();
    });

    it.each(["admin_operasional", "admin_pembayaran", "admin_manifest", "tour_leader", "jamaah"])(
      "returns 403 for non-super_admin role %s",
      async (role) => {
        authMock.mockResolvedValue({ user: { id: "u-1", role } });
        const req = new NextRequest("http://localhost/api/admin/operational-documents/doc-1", {
          method: "DELETE",
        });

        const res = await DELETE(req, { params: { id: "doc-1" } });
        expect(res.status).toBe(403);
        expect(repoMock.delete).not.toHaveBeenCalled();
      }
    );

    it("returns 404 when document does not exist", async () => {
      authMock.mockResolvedValue({ user: { id: "sa-1", role: "super_admin" } });
      repoMock.findById.mockResolvedValue(null);
      const req = new NextRequest("http://localhost/api/admin/operational-documents/missing", {
        method: "DELETE",
      });

      const res = await DELETE(req, { params: { id: "missing" } });
      expect(res.status).toBe(404);
      expect(repoMock.findById).toHaveBeenCalledWith("missing");
      expect(repoMock.delete).not.toHaveBeenCalled();
    });

    it("returns 409 and rejects deletion when document is ACTIVE", async () => {
      authMock.mockResolvedValue({ user: { id: "sa-1", role: "super_admin" } });
      repoMock.findById.mockResolvedValue({ id: "doc-1", version: "1.", status: "ACTIVE" });
      const req = new NextRequest("http://localhost/api/admin/operational-documents/doc-1", {
        method: "DELETE",
      });

      const res = await DELETE(req, { params: { id: "doc-1" } });
      const json = await res.json();
      expect(res.status).toBe(409);
      expect(json.success).toBe(false);
      expect(json.message).toMatch(/aktif/i);
      expect(repoMock.delete).not.toHaveBeenCalled();
    });

    it("returns 409 when repository throws ACTIVE_DOCUMENT_CANNOT_BE_DELETED", async () => {
      authMock.mockResolvedValue({ user: { id: "sa-1", role: "super_admin" } });
      repoMock.findById.mockResolvedValue({ id: "doc-1", version: "1.", status: "DRAFT" });
      repoMock.delete.mockRejectedValue(new Error("ACTIVE_DOCUMENT_CANNOT_BE_DELETED"));
      const req = new NextRequest("http://localhost/api/admin/operational-documents/doc-1", {
        method: "DELETE",
      });

      const res = await DELETE(req, { params: { id: "doc-1" } });
      const json = await res.json();
      expect(res.status).toBe(409);
      expect(json.success).toBe(false);
      expect(json.message).toMatch(/aktif/i);
    });

    it("returns 409 when repository throws DOCUMENT_DELETE_CONFLICT", async () => {
      authMock.mockResolvedValue({ user: { id: "sa-1", role: "super_admin" } });
      repoMock.findById.mockResolvedValue({ id: "doc-2", version: "26.1", status: "DRAFT" });
      repoMock.delete.mockRejectedValue(new Error("DOCUMENT_DELETE_CONFLICT"));
      const req = new NextRequest("http://localhost/api/admin/operational-documents/doc-2", {
        method: "DELETE",
      });

      const res = await DELETE(req, { params: { id: "doc-2" } });
      const json = await res.json();
      expect(res.status).toBe(409);
      expect(json.success).toBe(false);
    });

    it("deletes non-active document and returns 200 for super_admin", async () => {
      authMock.mockResolvedValue({ user: { id: "sa-1", role: "super_admin" } });
      repoMock.findById.mockResolvedValue({ id: "doc-2", version: "26.1", status: "DRAFT" });
      repoMock.delete.mockResolvedValue({ id: "doc-2", version: "26.1", status: "DRAFT" });
      const req = new NextRequest("http://localhost/api/admin/operational-documents/doc-2", {
        method: "DELETE",
      });

      const res = await DELETE(req, { params: { id: "doc-2" } });
      const json = await res.json();
      expect(res.status).toBe(200);
      expect(json.success).toBe(true);
      expect(json.data.id).toBe("doc-2");
      expect(repoMock.delete).toHaveBeenCalledWith("doc-2");
    });
  });

  describe("AturanOperasionalPage UI", () => {
    const initialDocs = [
      {
        id: "doc-1",
        type: "TERMS_CONDITIONS",
        title: "layanan jamaah",
        version: "1.",
        content: "<p>Isi v1</p>",
        status: "ACTIVE",
        effectiveDate: "2026-11-23T00:00:00.000Z",
        createdBy: "sa-1",
        createdAt: "2026-11-23T00:00:00.000Z",
      },
      {
        id: "doc-2",
        type: "TERMS_CONDITIONS",
        title: "Syarat dan Kondisi Umroh",
        version: "26.1",
        content: "<p>Isi draft</p>",
        status: "DRAFT",
        effectiveDate: null,
        createdBy: "sa-1",
        createdAt: "2026-08-12T00:00:00.000Z",
      },
    ];

    it("renders delete button on each version row, respects cancel, and deletes on confirm", async () => {
      let currentDocs = [...initialDocs];
      const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
        if (url.startsWith("/api/admin/operational-documents?") && (!init || init.method === undefined)) {
          return { ok: true, json: async () => ({ success: true, data: currentDocs }) };
        }
        if (url === "/api/admin/operational-documents/doc-2" && init?.method === "DELETE") {
          currentDocs = currentDocs.filter((d) => d.id !== "doc-2");
          return { ok: true, json: async () => ({ success: true, data: { id: "doc-2" } }) };
        }
        return { ok: true, json: async () => ({ success: true, data: [] }) };
      });
      vi.stubGlobal("fetch", fetchMock);

      const confirmSpy = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);

      render(<AturanOperasionalPage />);

      const deleteBtnDraft = await screen.findByRole("button", { name: "Hapus versi 26.1" });
      const deleteBtnActive = screen.getByRole("button", { name: "Hapus versi 1." });
      expect(deleteBtnActive).toBeDisabled();
      expect(deleteBtnActive).toHaveAttribute("title", "Versi aktif tidak dapat dihapus");
      expect(deleteBtnDraft).not.toBeDisabled();

      // Cancel confirmation -> no DELETE call
      fireEvent.click(deleteBtnDraft);
      expect(confirmSpy).toHaveBeenCalledTimes(1);
      expect(fetchMock).not.toHaveBeenCalledWith(
        "/api/admin/operational-documents/doc-2",
        expect.objectContaining({ method: "DELETE" })
      );

      // Confirm deletion -> DELETE called and row removed after refresh
      fireEvent.click(deleteBtnDraft);
      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledWith("/api/admin/operational-documents/doc-2", {
          method: "DELETE",
        });
      });
      await waitFor(() => {
        expect(screen.queryByRole("button", { name: "Hapus versi 26.1" })).not.toBeInTheDocument();
      });
    });

    it("displays error message when DELETE fails (e.g. 403 Forbidden)", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string, init?: RequestInit) => {
          if (url.startsWith("/api/admin/operational-documents?")) {
            return { ok: true, json: async () => ({ success: true, data: initialDocs }) };
          }
          if (init?.method === "DELETE") {
            return {
              ok: false,
              status: 403,
              json: async () => ({ success: false, message: "Role admin_operasional lacks delete on sistem" }),
            };
          }
          return { ok: true, json: async () => ({ success: true }) };
        })
      );
      vi.spyOn(window, "confirm").mockReturnValue(true);

      render(<AturanOperasionalPage />);
      const deleteBtn = await screen.findByRole("button", { name: "Hapus versi 26.1" });
      fireEvent.click(deleteBtn);

      expect(await screen.findByText("Role admin_operasional lacks delete on sistem")).toBeInTheDocument();
    });
  });
});
