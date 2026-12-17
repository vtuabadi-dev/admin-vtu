import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const { auth, pembayaranRepo } = vi.hoisted(() => ({
  auth: vi.fn(),
  pembayaranRepo: {
    syncPendingRegistrations: vi.fn(),
    getPendingReviewQueueCount: vi.fn(),
    getReviewQueue: vi.fn(),
    getRegistrationsAwaitingInvoice: vi.fn(),
  },
}));

vi.mock("@/server/auth", () => ({ auth }));
vi.mock("@/server/repositories", () => ({ pembayaranRepo }));

describe("Invoice review registrations", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    auth.mockResolvedValue({ user: { id: "admin", role: "super_admin" } });
    pembayaranRepo.syncPendingRegistrations.mockResolvedValue(undefined);
  });

  it("returns new registrations and omits registrations already in payment review", async () => {
    const payment = { id: "payment", kodeRegistrasi: "GRP-2026-00001" };
    const newRegistration = { id: "new", kodeRegistrasi: "GRP-2026-00002" };
    pembayaranRepo.getReviewQueue.mockResolvedValue([payment]);
    pembayaranRepo.getRegistrationsAwaitingInvoice.mockResolvedValue([
      { id: "existing", kodeRegistrasi: payment.kodeRegistrasi },
      newRegistration,
    ]);

    const response = await GET(new Request("http://localhost/api/pembayaran/review?status=all"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      data: [payment],
      registrationsAwaitingInvoice: [newRegistration],
    });
    expect(pembayaranRepo.syncPendingRegistrations).toHaveBeenCalledTimes(1);
  });

  it("keeps the payment-only filter and skips the draft registration query", async () => {
    pembayaranRepo.getReviewQueue.mockResolvedValue([]);

    const response = await GET(new Request("http://localhost/api/pembayaran/review?status=pending"));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ registrationsAwaitingInvoice: [] });
    expect(pembayaranRepo.getRegistrationsAwaitingInvoice).not.toHaveBeenCalled();
    expect(pembayaranRepo.syncPendingRegistrations).not.toHaveBeenCalled();
  });

  it("returns a count-only summary without loading the payment queue or syncing registrations", async () => {
    pembayaranRepo.getPendingReviewQueueCount.mockResolvedValue(7);

    const response = await GET(new Request("http://localhost/api/pembayaran/review?summary=count"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, count: 7 });
    expect(pembayaranRepo.getPendingReviewQueueCount).toHaveBeenCalledTimes(1);
    expect(pembayaranRepo.getReviewQueue).not.toHaveBeenCalled();
    expect(pembayaranRepo.syncPendingRegistrations).not.toHaveBeenCalled();
  });
});
