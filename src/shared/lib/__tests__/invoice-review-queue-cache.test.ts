import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("invoice review queue warmup cache", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("deduplicates a pending warmup and stores the queue in memory", async () => {
    const payload = {
      data: [{ id: "payment-1" }],
      registrationsAwaitingInvoice: [{ id: "registration-1" }],
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => payload,
    });
    vi.stubGlobal("fetch", fetchMock);

    const cache = await import("../invoice-review-queue-cache");
    const first = cache.warmReviewQueue();
    const second = cache.warmReviewQueue();

    expect(second).toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await expect(first).resolves.toEqual(payload);
    expect(cache.getInitialReviewQueue()).toEqual(payload.data);
    expect(cache.getInitialReviewRegistrations()).toEqual(payload.registrationsAwaitingInvoice);
    expect(cache.hasFreshReviewQueueWarmup()).toBe(true);
    expect(cache.getPendingReviewQueueWarmup()).toBeNull();
  });

  it("returns a graceful empty result when the warmup request fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    const cache = await import("../invoice-review-queue-cache");

    await expect(cache.warmReviewQueue()).resolves.toBeNull();
    expect(cache.cachedReviewQueue).toBeNull();
  });
});
