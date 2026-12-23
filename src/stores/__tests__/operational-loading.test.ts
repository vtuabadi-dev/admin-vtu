import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useOperationalStore } from "@/stores/operational-store";

describe("operational data loading", () => {
  beforeEach(() => {
    useOperationalStore.setState({
      isLoaded: false,
      stats: null,
      keberangkatanList: [],
      scores: {},
      intelMap: {},
      loadError: null,
      isAnalyticsLoading: false,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shares requests between the splash screen and dashboard", async () => {
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      json: async () => url.includes("dokumen/review?summary=count")
        ? { count: 4 }
        : { data: url.includes("stats") ? { totalJamaah: 7 } : [] },
    }));
    vi.stubGlobal("fetch", fetchMock);
    await Promise.all([
      useOperationalStore.getState().loadAllData(),
      useOperationalStore.getState().loadAllData(),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(8);
    expect(fetchMock).toHaveBeenCalledWith("/api/jamaah");
    expect(fetchMock).toHaveBeenCalledWith("/api/groups?view=basic");
    expect(fetchMock).toHaveBeenCalledWith("/api/pembayaran/review?summary=count");
    expect(fetchMock).toHaveBeenCalledWith("/api/dokumen/review?summary=count");
    expect(useOperationalStore.getState().stats?.totalJamaah).toBe(7);
    expect(useOperationalStore.getState().pendingDocReviewCount).toBe(4);
    expect(useOperationalStore.getState().isLoaded).toBe(true);
  });

  it("does not cache failed critical requests as a successful empty dashboard and allows retry", async () => {
    const fetchMock = vi.fn(async () => ({ ok: false }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(useOperationalStore.getState().loadAllData()).resolves.toBeUndefined();
    expect(useOperationalStore.getState().loadError).toContain("Gagal memuat");
    expect(useOperationalStore.getState().isLoaded).toBe(false);
    fetchMock.mockImplementation(async () => ({ ok: true, json: async () => ({ data: [] }) }) as any);
    await useOperationalStore.getState().loadAllData();
    expect(useOperationalStore.getState().isLoaded).toBe(true);
    expect(useOperationalStore.getState().loadError).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(16);
  });

  it("(a) loadAllData() does not call readiness-score or intelligence endpoints even when packages exist", async () => {
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      json: async () => ({
        data: url.includes("stats")
          ? { totalJamaah: 7 }
          : url === "/api/keberangkatan"
            ? [{ id: "pkg-1" }, { id: "pkg-2" }]
            : [],
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    await useOperationalStore.getState().loadAllData();

    const calledUrls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(calledUrls).toHaveLength(8);
    expect(calledUrls.some((u) => u.includes("readiness-score") || u.includes("intelligence"))).toBe(false);
    expect(useOperationalStore.getState().isLoaded).toBe(true);
    expect(useOperationalStore.getState().isAnalyticsLoading).toBe(false);
  });

  it("(c) loadAnalyticsFor produces identical scores/intelMap, processes in batches of 4, and skips IDs loaded < 60s ago", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T10:00:00Z"));

    const expectedScore = { overallScore: 85, breakdown: [{ key: "dokumen", score: 90 }] };
    const expectedIntel = { totalJamaah: 12, warningCount: 1, manifestIncomplete: 0, roomingIncomplete: 1 };

    let inFlight = 0;
    let maxInFlight = 0;
    const fetchMock = vi.fn(async (url: string) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await Promise.resolve();
      inFlight -= 1;
      if (url.includes("readiness-score")) {
        return { ok: true, json: async () => ({ data: expectedScore }) };
      }
      return { ok: true, json: async () => ({ data: expectedIntel }) };
    });
    vi.stubGlobal("fetch", fetchMock);

    await useOperationalStore.getState().loadAnalyticsFor(["pkg-1", "pkg-2", "pkg-3", "pkg-4", "pkg-5"]);

    // 5 packages * 2 endpoints = 10 calls; batch 4 means max 4 packages (8 requests) concurrently
    expect(fetchMock).toHaveBeenCalledTimes(10);
    expect(maxInFlight).toBeLessThanOrEqual(8);
    expect(useOperationalStore.getState().scores["pkg-1"]).toEqual(expectedScore);
    expect(useOperationalStore.getState().intelMap["pkg-1"]).toEqual(expectedIntel);
    expect(useOperationalStore.getState().scores["pkg-5"]).toEqual(expectedScore);
    expect(useOperationalStore.getState().isAnalyticsLoading).toBe(false);

    // Within 60s: pkg-1 is skipped, only pkg-6 is fetched
    fetchMock.mockClear();
    vi.advanceTimersByTime(30_000);
    await useOperationalStore.getState().loadAnalyticsFor(["pkg-1", "pkg-6"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.every(([url]) => String(url).includes("pkg-6"))).toBe(true);

    // After 60s TTL expires: pkg-1 is fetched again
    fetchMock.mockClear();
    vi.advanceTimersByTime(31_000);
    await useOperationalStore.getState().loadAnalyticsFor(["pkg-1"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.every(([url]) => String(url).includes("pkg-1"))).toBe(true);
  });

  it("(d) loadAnalyticsFor merges results without overwriting existing scores/intelMap for other package IDs", async () => {
    const existingScore = { overallScore: 95 } as any;
    const existingIntel = { totalJamaah: 40, warningCount: 0 };
    useOperationalStore.setState({
      scores: { "pkg-existing": existingScore },
      intelMap: { "pkg-existing": existingIntel },
    });

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("readiness-score")) {
        return { ok: true, json: async () => ({ data: { overallScore: 70 } }) };
      }
      return { ok: true, json: async () => ({ data: { totalJamaah: 10, warningCount: 2 } }) };
    });
    vi.stubGlobal("fetch", fetchMock);

    await useOperationalStore.getState().loadAnalyticsFor(["pkg-new"]);

    const state = useOperationalStore.getState();
    expect(state.scores["pkg-existing"]).toEqual(existingScore);
    expect(state.intelMap["pkg-existing"]).toEqual(existingIntel);
    expect(state.scores["pkg-new"]).toEqual({ overallScore: 70 });
    expect(state.intelMap["pkg-new"]).toEqual({ totalJamaah: 10, warningCount: 2 });
  });

  it("stops an older loadAnalyticsFor batch loop when a newer loadAnalyticsFor run starts", async () => {
    let releaseFirstBatch!: () => void;
    const firstBatchPending = new Promise<void>((resolve) => {
      releaseFirstBatch = resolve;
    });
    const calledUrls: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calledUrls.push(String(url));
        if (String(url).includes("pkg-1")) {
          await firstBatchPending;
          if (init?.signal?.aborted) {
            throw Object.assign(new Error("Aborted"), { name: "AbortError" });
          }
        }
        return {
          ok: true,
          json: async () => ({
            data: String(url).includes("pkg-newer") ? { overallScore: 99 } : { overallScore: 10 },
          }),
        };
      })
    );

    const firstRun = useOperationalStore
      .getState()
      .loadAnalyticsFor(["pkg-1", "pkg-2", "pkg-3", "pkg-4", "pkg-batch2"]);

    await vi.waitFor(() => expect(calledUrls.some((u) => u.includes("pkg-1"))).toBe(true));

    const secondRun = useOperationalStore.getState().loadAnalyticsFor(["pkg-newer"]);
    releaseFirstBatch();
    await Promise.all([firstRun, secondRun]);

    // Second batch of firstRun ("pkg-batch2") must never be requested, and pkg-1 must not overwrite newer state
    expect(calledUrls.some((u) => u.includes("pkg-batch2"))).toBe(false);
    expect(useOperationalStore.getState().scores["pkg-newer"]).toEqual({ overallScore: 99 });
    expect(useOperationalStore.getState().scores["pkg-1"]).toBeUndefined();
    expect(useOperationalStore.getState().isAnalyticsLoading).toBe(false);
  });
});
