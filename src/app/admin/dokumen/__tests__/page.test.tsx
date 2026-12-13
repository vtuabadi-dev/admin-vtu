import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { useSessionMock, useSearchParamsMock, setJamaahListMock, storeState } = vi.hoisted(() => {
  const setJamaahListMock = vi.fn();
  const storeState = {
    keberangkatanList: [{ id: "kbr-1", namaPaket: "Paket Uji", tanggalBerangkat: "2027-01-02T00:00:00.000Z" }],
    groupList: [{ id: "grp-1", namaGroup: "Group Uji", kodeRegistrasi: "GRP-2026-0014", paketKeberangkatanId: "kbr-1" }],
    jamaahList: [] as any[],
    isLoaded: true,
    setJamaahList: setJamaahListMock,
    setKeberangkatanList: vi.fn(),
    setGroupList: vi.fn(),
  };
  return {
    useSessionMock: vi.fn(),
    useSearchParamsMock: vi.fn(),
    setJamaahListMock,
    storeState,
  };
});

vi.mock("next/navigation", () => ({
  useSearchParams: useSearchParamsMock,
}));

vi.mock("@/shared/hooks/use-session", () => ({
  useSession: useSessionMock,
}));

vi.mock("@/stores/operational-store", () => {
  const hook = Object.assign(
    (selector: (state: typeof storeState) => unknown) => selector(storeState),
    { getState: () => storeState },
  );
  return { useOperationalStore: hook };
});

vi.mock("../_components/PasFotoStudio", () => ({
  default: () => <div data-testid="pas-foto-studio" />,
}));

import DokumenPage from "../page";

const uploadedAt = "2026-12-12T01:00:00.000Z";
const member = {
  id: "j-1",
  namaLengkap: "SUPRIONO",
  jenisKelamin: "L",
  nomorPeserta: "PS/2026/0014/1",
  registrationId: "GRP-2026-0014-1",
  groupId: "grp-1",
  dokumen: [
    {
      id: "doc-paspor",
      jamaahId: "j-1",
      jenis: "paspor",
      fileUrl: "/api/storage/download?id=page-one",
      endorsementFileUrl: "/api/storage/download?id=page-two",
      endorsementName: "SUPRIONO BIN TEST",
      status: "verified",
      dataStatus: "valid",
      uploadedAt,
      manualData: { namaLengkap: "SUPRIONO BIN TEST", nomorPaspor: "X9607704" },
    },
  ],
};

describe("DokumenPage — Delete Document Button & Google Drive Cleanup Flow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storeState.jamaahList = [member];
    useSessionMock.mockReturnValue({ role: "admin_dokumen" });
    useSearchParamsMock.mockReturnValue(new URLSearchParams("tab=upload&kodeRegistrasi=GRP-2026-0014"));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("shows delete button only for uploaded slots, confirms, calls DELETE with uploadedAt, and clears state", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/jamaah?search=")) {
        return { ok: true, json: async () => ({ success: true, data: [member] }) };
      }
      if (url === "/api/jamaah/j-1/dokumen") {
        return { ok: true, json: async () => ({ success: true, data: member.dokumen }) };
      }
      if (url.startsWith("/api/jamaah?groupId=")) {
        return { ok: true, json: async () => ({ success: true, data: [member] }) };
      }
      if (url.startsWith("/api/dokumen/doc-paspor") && init?.method === "DELETE") {
        return { ok: true, json: async () => ({ success: true }) };
      }
      return { ok: true, json: async () => ({ success: true, data: [] }) };
    });
    vi.stubGlobal("fetch", fetchMock);
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);

    render(<DokumenPage />);

    const deletePasporBtn = await screen.findByRole("button", { name: "Hapus Paspor" });
    expect(screen.queryByRole("button", { name: "Hapus KTP" })).not.toBeInTheDocument();

    // Cancel confirmation -> no DELETE call
    fireEvent.click(deletePasporBtn);
    expect(confirmSpy).toHaveBeenCalledWith(
      "Hapus Paspor untuk SUPRIONO? File yang terhubung akan dipindahkan ke Sampah Google Drive."
    );
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining("/api/dokumen/doc-paspor"),
      expect.objectContaining({ method: "DELETE" })
    );

    // Confirm deletion -> DELETE called with uploadedAt query and UI slot reset
    fireEvent.click(deletePasporBtn);
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/dokumen/doc-paspor?uploadedAt=${encodeURIComponent(uploadedAt)}`,
        { method: "DELETE" }
      );
    });
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Hapus Paspor" })).not.toBeInTheDocument();
    });
    expect(setJamaahListMock).toHaveBeenCalledWith([
      expect.objectContaining({ id: "j-1", dokumen: [] }),
    ]);
  });

  it("alerts error and keeps document when DELETE fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.startsWith("/api/jamaah?search=")) {
          return { ok: true, json: async () => ({ success: true, data: [member] }) };
        }
        if (url === "/api/jamaah/j-1/dokumen") {
          return { ok: true, json: async () => ({ success: true, data: member.dokumen }) };
        }
        if (url.startsWith("/api/jamaah?groupId=")) {
          return { ok: true, json: async () => ({ success: true, data: [member] }) };
        }
        if (init?.method === "DELETE") {
          return {
            ok: false,
            status: 500,
            json: async () => ({ success: false, message: "Gagal menghapus dokumen. Silakan coba lagi." }),
          };
        }
        return { ok: true, json: async () => ({ success: true, data: [] }) };
      })
    );
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => {});

    render(<DokumenPage />);
    const deletePasporBtn = await screen.findByRole("button", { name: "Hapus Paspor" });
    fireEvent.click(deletePasporBtn);

    await waitFor(() => {
      expect(alertSpy).toHaveBeenCalledWith("Gagal menghapus dokumen. Silakan coba lagi.");
    });
    expect(screen.getByRole("button", { name: "Hapus Paspor" })).toBeInTheDocument();
  });

  it("hides delete button for roles without dokumen:create permission", async () => {
    useSessionMock.mockReturnValue({ role: "admin_pembayaran" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.startsWith("/api/jamaah?search=")) {
          return { ok: true, json: async () => ({ success: true, data: [member] }) };
        }
        if (url === "/api/jamaah/j-1/dokumen") {
          return { ok: true, json: async () => ({ success: true, data: member.dokumen }) };
        }
        if (url.startsWith("/api/jamaah?groupId=")) {
          return { ok: true, json: async () => ({ success: true, data: [member] }) };
        }
        return { ok: true, json: async () => ({ success: true, data: [] }) };
      })
    );

    render(<DokumenPage />);
    await screen.findByText("SUPRIONO");
    await waitFor(() => {
      expect(screen.getByText("Tersimpan")).toBeInTheDocument();
    });
    expect(screen.queryByRole("button", { name: "Hapus Paspor" })).not.toBeInTheDocument();
  });
});
