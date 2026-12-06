import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PengaturanPage from "../page";
import { useAuthStore } from "@/stores/auth-store";
import type { OperationalRole } from "@/shared/types";

let mockSearchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useSearchParams: () => mockSearchParams,
}));

vi.mock("../components/OcrSettingsTab", () => ({
  OcrSettingsTab: () => <div data-testid="ocr-settings-content">Integrasi OCR Content</div>,
}));

vi.mock("../components/TelegramBroadcastTab", () => ({
  TelegramBroadcastTab: () => <div data-testid="telegram-broadcast-content">Broadcast Telegram Content</div>,
}));

const ALL_TAB_LABELS = [
  "Profil Perusahaan (PT)",
  "Akun Admin",
  "Preferensi Sistem",
  "Notifikasi",
  "Broadcast Telegram",
  "Aturan Operasional",
  "Integrasi OCR",
  "Infrastruktur",
];

function setupUser(role: OperationalRole, secondaryRoles: OperationalRole[] = []) {
  useAuthStore.setState({
    user: {
      id: "user-1",
      name: "Test User",
      email: "test@vtu.id",
      role,
      secondaryRoles,
    },
    isAuthenticated: true,
    isLoading: false,
  });

  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url === "/api/auth/session") {
        return {
          ok: true,
          json: async () => ({ user: { id: "user-1", role, secondaryRoles } }),
        };
      }
      if (url === "/api/admin/profile") {
        return {
          ok: true,
          json: async () => ({
            success: true,
            data: {
              name: "Test User",
              email: "test@vtu.id",
              phone: "08123456789",
              role,
              secondaryRoles,
              kantorCabang: "Malang",
            },
          }),
        };
      }
      if (url === "/api/admin/settings/general") {
        return {
          ok: true,
          json: async () => ({ success: true, data: {} }),
        };
      }
      return { ok: true, json: async () => ({ success: true, data: {} }) };
    })
  );
}

describe("PengaturanPage tab visibility by role and secondaryRoles", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParams = new URLSearchParams();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each<OperationalRole>(["super_admin", "admin_operasional"])(
    "shows all 8 tabs and opens Profil Perusahaan (PT) initially for %s",
    async (role) => {
      setupUser(role);
      render(<PengaturanPage />);

      expect(await screen.findByRole("heading", { name: "Pengaturan" })).toBeInTheDocument();

      for (const label of ALL_TAB_LABELS) {
        expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
      }

      const initialTabButton = screen.getByRole("button", { name: "Profil Perusahaan (PT)" });
      expect(initialTabButton.className).toContain("text-primary");
      expect(screen.getByText("Badan Hukum & Identitas Resmi")).toBeInTheDocument();
    }
  );

  it.each<OperationalRole>([
    "admin_pembayaran",
    "admin_manifest",
    "admin_dokumen",
    "admin_badal",
    "tour_leader",
  ])("shows ONLY Akun Admin tab and activates akun initially for %s", async (role) => {
    setupUser(role);
    render(<PengaturanPage />);

    expect(await screen.findByRole("heading", { name: "Pengaturan" })).toBeInTheDocument();

    const akunBtn = screen.getByRole("button", { name: "Akun Admin" });
    expect(akunBtn).toBeInTheDocument();
    expect(akunBtn.className).toContain("text-primary");

    for (const label of ALL_TAB_LABELS.filter((l) => l !== "Akun Admin")) {
      expect(screen.queryByRole("button", { name: label })).not.toBeInTheDocument();
    }

    expect(await screen.findByText("Informasi Akun & Pengelola")).toBeInTheDocument();
  });

  it("blocks jamaah at PermissionGuard (0 settings tabs shown)", async () => {
    setupUser("jamaah");
    render(<PengaturanPage />);

    expect(await screen.findByText("Akses Dibatasi")).toBeInTheDocument();
    for (const label of ALL_TAB_LABELS) {
      expect(screen.queryByRole("button", { name: label })).not.toBeInTheDocument();
    }
  });

  it("grants all 8 tabs when non-operational primary role has secondaryRoles admin_operasional or super_admin", async () => {
    setupUser("admin_pembayaran", ["admin_operasional"]);
    render(<PengaturanPage />);

    expect(await screen.findByRole("heading", { name: "Pengaturan" })).toBeInTheDocument();

    for (const label of ALL_TAB_LABELS) {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: "Profil Perusahaan (PT)" }).className).toContain("text-primary");
    expect(screen.getByText("Badan Hukum & Identitas Resmi")).toBeInTheDocument();
  });

  it("keeps restricted view when secondaryRoles do not include super_admin or admin_operasional", async () => {
    setupUser("admin_pembayaran", ["admin_manifest", "admin_dokumen"]);
    render(<PengaturanPage />);

    expect(await screen.findByRole("heading", { name: "Pengaturan" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Akun Admin" })).toBeInTheDocument();
    for (const label of ALL_TAB_LABELS.filter((l) => l !== "Akun Admin")) {
      expect(screen.queryByRole("button", { name: label })).not.toBeInTheDocument();
    }
    expect(await screen.findByText("Informasi Akun & Pengelola")).toBeInTheDocument();
  });

  it.each(["perusahaan", "sistem", "notifikasi", "broadcast", "operasional", "ocr", "infra"])(
    "redirects disallowed ?tab=%s back to akun for restricted role",
    async (disallowedTab) => {
      mockSearchParams = new URLSearchParams(`tab=${disallowedTab}`);
      setupUser("admin_pembayaran");
      render(<PengaturanPage />);

      expect(await screen.findByRole("heading", { name: "Pengaturan" })).toBeInTheDocument();
      const akunBtn = screen.getByRole("button", { name: "Akun Admin" });
      expect(akunBtn.className).toContain("text-primary");
      expect(await screen.findByText("Informasi Akun & Pengelola")).toBeInTheDocument();
      expect(screen.queryByTestId("ocr-settings-content")).not.toBeInTheDocument();
      expect(screen.queryByTestId("telegram-broadcast-content")).not.toBeInTheDocument();
    }
  );

  it("respects ?tab=ocr for role with secondary admin_operasional", async () => {
    mockSearchParams = new URLSearchParams("tab=ocr");
    setupUser("admin_pembayaran", ["admin_operasional"]);
    render(<PengaturanPage />);

    expect(await screen.findByRole("heading", { name: "Pengaturan" })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Integrasi OCR" }).className).toContain("text-primary");
    });
    expect(screen.getByTestId("ocr-settings-content")).toBeInTheDocument();
  });
});
