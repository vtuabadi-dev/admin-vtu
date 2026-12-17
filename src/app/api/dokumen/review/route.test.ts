import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const { auth, dokumenRepo } = vi.hoisted(() => ({
  auth: vi.fn(),
  dokumenRepo: {
    getReviewQueue: vi.fn(),
    getReviewQueueCount: vi.fn(),
  },
}));

vi.mock("@/server/auth", () => ({ auth }));
vi.mock("@/server/repositories", () => ({ dokumenRepo, auditRepo: {} }));

describe("document review queue", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    auth.mockResolvedValue({ user: { id: "admin", role: "super_admin" } });
  });

  it("returns a count-only summary without loading document rows", async () => {
    dokumenRepo.getReviewQueueCount.mockResolvedValue(12);

    const response = await GET(new Request("http://localhost/api/dokumen/review?summary=count"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, count: 12 });
    expect(dokumenRepo.getReviewQueueCount).toHaveBeenCalledTimes(1);
    expect(dokumenRepo.getReviewQueue).not.toHaveBeenCalled();
  });
});
