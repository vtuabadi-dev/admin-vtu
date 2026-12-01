import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminDashboardPage from "../page";
import { useOperationalStore } from "@/stores/operational-store";
import type { Keberangkatan } from "@/shared/types";

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: any) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@/server/actions/api", () => ({
  getJamaahList: vi.fn(async () => []),
  getGroupList: vi.fn(async () => []),
}));

function makeKbr(id: string, kode: string, namaPaket: string): Keberangkatan {
  return {
    id,
    kode,
    namaPaket,
    tanggalBerangkat: "2027-01-10T00:00:00.000Z",
    maxSeat: 45,
    kuota: 45,
    terisi: 10,
    status: "aktif",
  } as unknown as Keberangkatan;
}

const originalLoadAnalyticsFor = useOperationalStore.getState().loadAnalyticsFor;

describe("AdminDashboardPage analytics loading", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useOperationalStore.setState({
      loadAnalyticsFor: originalLoadAnalyticsFor,
      isLoaded: true,
      stats: {
        totalJamaah: 20,
        totalGroup: 4,
        totalBerangkat: 0,
        dokumenLengkap: 15,
        dokumenKurang: 5,
        pembayaranLunas: 10,
        pembayaranPending: 10,
        pembayaranOverdue: 0,
        keberangkatanMendatang: 2,
      } as any,
      alerts: [],
      keberangkatanList: [
        makeKbr("pkg-visible-1", "PKT-001", "Umroh Syawal"),
        makeKbr("pkg-visible-2", "PKT-002", "Umroh Dzulqadah"),
      ],
      invoices: [],
      pendingReviewCount: 0,
      pendingDocReviewCount: 0,
      scores: {},
      intelMap: {},
      loadError: null,
      isAnalyticsLoading: false,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("(b) calls loadAnalyticsFor only for packages shown in Keberangkatan Mendatang table and selected dropdown", async () => {
    const loadAnalyticsForSpy = vi.fn(async (_ids: string[], _signal?: AbortSignal) => {});
    useOperationalStore.setState({ loadAnalyticsFor: loadAnalyticsForSpy });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("system-health")) {
          return { ok: true, json: async () => ({ data: { operational: [] } }) };
        }
        return { ok: true, json: async () => ({ data: null }) };
      })
    );

    render(<AdminDashboardPage />);

    await waitFor(() => expect(loadAnalyticsForSpy).toHaveBeenCalled());
    const [initialIds, initialSignal] = loadAnalyticsForSpy.mock.calls[0]!;
    expect(initialIds).toEqual(["pkg-visible-1", "pkg-visible-2"]);
    expect(initialSignal).toBeInstanceOf(AbortSignal);

    // Selecting one package in the dropdown filters the table and requests analytics only for that package
    loadAnalyticsForSpy.mockClear();
    const dropdown = screen.getByRole("combobox");
    fireEvent.change(dropdown, { target: { value: "pkg-visible-2" } });

    await waitFor(() => expect(loadAnalyticsForSpy).toHaveBeenCalled());
    const [filteredIds] = loadAnalyticsForSpy.mock.calls[0]!;
    expect(filteredIds).toEqual(["pkg-visible-2"]);
  });

  it("(c) renders SKOR and STATUS INTEL columns identically using store scores and intelMap", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("system-health")) {
          return { ok: true, json: async () => ({ data: { operational: [] } }) };
        }
        if (url.includes("pkg-visible-1/readiness-score")) {
          return { ok: true, json: async () => ({ data: { overallScore: 88 } }) };
        }
        if (url.includes("pkg-visible-1/intelligence")) {
          return {
            ok: true,
            json: async () => ({
              data: { warningCount: 1, manifestIncomplete: 1, roomingIncomplete: 0 },
            }),
          };
        }
        if (url.includes("pkg-visible-2/readiness-score")) {
          return { ok: true, json: async () => ({ data: { overallScore: 95 } }) };
        }
        if (url.includes("pkg-visible-2/intelligence")) {
          return {
            ok: true,
            json: async () => ({
              data: { warningCount: 0, manifestIncomplete: 0, roomingIncomplete: 0 },
            }),
          };
        }
        return { ok: true, json: async () => ({ data: null }) };
      })
    );

    render(<AdminDashboardPage />);

    expect(await screen.findByText("88")).toBeInTheDocument();
    expect(await screen.findByText("2 isu")).toBeInTheDocument();
    expect(await screen.findByText("95")).toBeInTheDocument();
    expect(await screen.findByText("OK")).toBeInTheDocument();
  });

  it("(e) aborts in-flight analytics requests and stops remaining batches on dashboard unmount", async () => {
    useOperationalStore.setState({
      keberangkatanList: [
        makeKbr("pkg-u1", "PKT-U1", "Paket 1"),
        makeKbr("pkg-u2", "PKT-U2", "Paket 2"),
        makeKbr("pkg-u3", "PKT-U3", "Paket 3"),
        makeKbr("pkg-u4", "PKT-U4", "Paket 4"),
        makeKbr("pkg-u5", "PKT-U5", "Paket 5"),
      ],
    });

    const capturedSignals: AbortSignal[] = [];
    const requestedUrls: string[] = [];
    let releasePending!: () => void;
    const pendingAnalytics = new Promise<void>((resolve) => {
      releasePending = resolve;
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.includes("system-health")) {
          return { ok: true, json: async () => ({ data: { operational: [] } }) };
        }
        requestedUrls.push(String(url));
        if (init?.signal) capturedSignals.push(init.signal);
        await pendingAnalytics;
        if (init?.signal?.aborted) {
          throw Object.assign(new Error("Aborted"), { name: "AbortError" });
        }
        return { ok: true, json: async () => ({ data: { overallScore: 80 } }) };
      })
    );

    const { unmount } = render(<AdminDashboardPage />);

    await waitFor(() => expect(capturedSignals.length).toBeGreaterThan(0));
    expect(capturedSignals.every((s) => !s.aborted)).toBe(true);

    unmount();

    expect(capturedSignals.every((s) => s.aborted)).toBe(true);
    releasePending();
    await waitFor(() => expect(useOperationalStore.getState().isAnalyticsLoading).toBe(false));
    expect(requestedUrls.some((u) => u.includes("pkg-u5"))).toBe(false);
  });
});
