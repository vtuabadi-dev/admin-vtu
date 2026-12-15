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
    storeState.keberangkatanList = [{ id: "kbr-1", namaPaket: "Paket Uji", tanggalBerangkat: "2027-01-02T00:00:00.000Z" }];
    storeState.groupList = [{ id: "grp-1", namaGroup: "Group Uji", kodeRegistrasi: "GRP-2026-0014", paketKeberangkatanId: "kbr-1" }];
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

describe("DokumenPage — Rekap Dokumen & Arsip Dokumen Tabs", () => {
  const pkgUpcoming = {
    id: "kbr-up",
    namaPaket: "Paket Akan Berangkat Jan 2027",
    tanggalBerangkat: "2027-01-10T00:00:00.000Z",
    tanggalPulang: "2027-01-20T00:00:00.000Z",
    maskapai: "GARUDA",
    status: "open",
  };
  const pkgInProgress = {
    id: "kbr-inprog",
    namaPaket: "Paket Sedang Berangkat Des 2026",
    tanggalBerangkat: "2026-12-14T00:00:00.000Z",
    tanggalPulang: "2026-12-26T00:00:00.000Z",
    maskapai: "SAUDIA",
    status: "departed",
  };
  const pkgReturned = {
    id: "kbr-ret",
    namaPaket: "Paket Sudah Pulang Nov 2026",
    tanggalBerangkat: "2026-11-10T00:00:00.000Z",
    tanggalPulang: "2026-11-22T00:00:00.000Z",
    maskapai: "GARUDA",
    status: "completed",
  };

  const jamaahUp = {
    id: "j-up",
    namaLengkap: "JAMAAH UPCOMING",
    jenisKelamin: "L",
    nomorPeserta: "PS/2027/0001/1",
    registrationId: "GRP-2027-0001-1",
    groupId: "grp-up",
    createdAt: "2026-12-01T00:00:00.000Z",
    dokumen: [],
  };
  const jamaahInProg = {
    id: "j-inprog",
    namaLengkap: "JAMAAH SEDANG BERANGKAT",
    jenisKelamin: "P",
    nomorPeserta: "PS/2026/0014/1",
    registrationId: "GRP-2026-0014-1",
    groupId: "grp-inprog",
    createdAt: "2026-11-20T00:00:00.000Z",
    dokumen: [],
  };
  const jamaahRet = {
    id: "j-ret",
    namaLengkap: "JAMAAH SUDAH PULANG",
    jenisKelamin: "L",
    nomorPeserta: "PS/2026/0009/1",
    registrationId: "GRP-2026-0009-1",
    groupId: "grp-ret",
    createdAt: "2026-10-10T00:00:00.000Z",
    dokumen: [],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-15T10:00:00.000Z"));
    // Place archived/departed packages first in keberangkatanList to prove Rekap still defaults to upcoming
    storeState.keberangkatanList = [pkgReturned, pkgInProgress, pkgUpcoming];
    storeState.groupList = [
      { id: "grp-up", namaGroup: "Grup Upcoming", kodeRegistrasi: "GRP-2027-0001", paketKeberangkatanId: "kbr-up" },
      { id: "grp-inprog", namaGroup: "Grup Berangkat", kodeRegistrasi: "GRP-2026-0014", paketKeberangkatanId: "kbr-inprog" },
      { id: "grp-ret", namaGroup: "Grup Pulang", kodeRegistrasi: "GRP-2026-0009", paketKeberangkatanId: "kbr-ret" },
    ];
    storeState.jamaahList = [jamaahUp, jamaahInProg, jamaahRet];
    useSessionMock.mockReturnValue({ role: "admin_dokumen" });
    useSearchParamsMock.mockReturnValue(new URLSearchParams(""));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("separates upcoming packages in Rekap Dokumen and shows sedang berangkat / sudah pulang in Arsip Dokumen", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/jamaah?keberangkatanId=kbr-up") {
        return { ok: true, json: async () => ({ success: true, data: [jamaahUp] }) };
      }
      if (url === "/api/jamaah?keberangkatanId=kbr-inprog") {
        return { ok: true, json: async () => ({ success: true, data: [jamaahInProg] }) };
      }
      if (url === "/api/jamaah?keberangkatanId=kbr-ret") {
        return { ok: true, json: async () => ({ success: true, data: [jamaahRet] }) };
      }
      return { ok: true, json: async () => ({ success: true, data: [] }) };
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<DokumenPage />);

    // Tab Arsip Dokumen tampil dengan count 2 (1 sedang berangkat + 1 sudah pulang)
    const arsipTabBtn = await screen.findByRole("button", { name: /Arsip Dokumen/i });
    expect(arsipTabBtn).toHaveTextContent("2");

    // Tab Rekap Dokumen hanya menampilkan jamaah paket akan berangkat
    expect(await screen.findByText("JAMAAH UPCOMING")).toBeInTheDocument();
    expect(screen.queryByText("JAMAAH SEDANG BERANGKAT")).not.toBeInTheDocument();
    expect(screen.queryByText("JAMAAH SUDAH PULANG")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/jamaah?keberangkatanId=kbr-up");

    // Pindah ke tab Arsip Dokumen -> default ke paket terbaru (Sedang Berangkat)
    fireEvent.click(arsipTabBtn);
    expect(await screen.findByText("JAMAAH SEDANG BERANGKAT")).toBeInTheDocument();
    expect(screen.queryByText("JAMAAH UPCOMING")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/jamaah?keberangkatanId=kbr-inprog");

    // Filter ke Sudah Pulang -> menampilkan paket sudah pulang dan jamaahnya
    const returnedFilterBtn = screen.getByRole("button", { name: /Sudah Pulang/i });
    fireEvent.click(returnedFilterBtn);
    expect(await screen.findByText("JAMAAH SUDAH PULANG")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/jamaah?keberangkatanId=kbr-ret");
  });
});
