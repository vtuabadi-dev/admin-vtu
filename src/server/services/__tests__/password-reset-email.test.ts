import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getPasswordResetEmailProvider,
  hashPasswordResetValue,
  isValidPasswordResetEmail,
  normalizePasswordResetEmail,
  validateResetPassword,
} from "../password-reset-email";

describe("password-reset-email security helpers", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("normalizes email and validates a conservative address shape", () => {
    expect(normalizePasswordResetEmail("  Admin@VTU.ID ")).toBe("admin@vtu.id");
    expect(isValidPasswordResetEmail("admin@vtu.id")).toBe(true);
    expect(isValidPasswordResetEmail("admin-vtu.id")).toBe(false);
  });

  it("uses keyed, purpose-separated digests for OTPs and tokens", () => {
    const otpDigest = hashPasswordResetValue("a-test-secret-with-at-least-32-characters", "otp", "user-1:123456");
    expect(otpDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(otpDigest).toBe(hashPasswordResetValue("a-test-secret-with-at-least-32-characters", "otp", "user-1:123456"));
    expect(otpDigest).not.toBe(hashPasswordResetValue("a-test-secret-with-at-least-32-characters", "reset-token", "user-1:123456"));
  });

  it("selects only SMTP or Resend and fails closed without a real sender", () => {
    vi.stubEnv("SMTP_USER", "");
    vi.stubEnv("SMTP_PASS", "");
    vi.stubEnv("GMAIL_USER", "");
    vi.stubEnv("GMAIL_APP_PASSWORD", "");
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "configured-but-not-transactional");
    expect(() => getPasswordResetEmailProvider()).toThrow(/transactional/i);

    vi.stubEnv("RESEND_API_KEY", "resend-test-key");
    expect(getPasswordResetEmailProvider().name).toBe("resend");
  });

  it("enforces the existing password complexity policy", () => {
    expect(validateResetPassword("short")).toMatch(/8 karakter/);
    expect(validateResetPassword("password123")).toMatch(/kapital/);
    expect(validateResetPassword("PASSWORD123")).toMatch(/huruf kecil/);
    expect(validateResetPassword("PasswordOnly")).toMatch(/angka/);
    expect(validateResetPassword("Password123")).toBeNull();
  });
});
