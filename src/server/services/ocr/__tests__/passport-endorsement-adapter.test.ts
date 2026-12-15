import { describe, expect, it, vi } from "vitest";
import { googleAiStudioAdapter } from "../adapters/google-ai-studio.adapter";

const { generateContent } = vi.hoisted(() => ({ generateContent: vi.fn() }));
vi.mock("@google/generative-ai", () => ({
  SchemaType: { OBJECT: "object", STRING: "string" },
  GoogleGenerativeAI: class {
    getGenerativeModel() {
      return { generateContent };
    }
  },
}));
vi.mock("../registry", () => ({ loadProviders: vi.fn().mockResolvedValue([]) }));
vi.mock("../cooldown-manager", () => ({
  reactivateExpiredCooldowns: vi.fn().mockResolvedValue(undefined),
  isInCooldown: vi.fn().mockReturnValue(false),
}));

describe("OCR paspor dengan endorsement", () => {
  it("reads biodata and reconstructs NIK from page-one MRZ without returning a name", async () => {
    generateContent.mockResolvedValueOnce({ response: { text: () => JSON.stringify({
      namaLengkap: "NAMA HALAMAN SATU",
      nomorPaspor: "X4573266",
      tempatLahir: "MALANG",
      tanggalLahir: "1992-08-12",
      nik: "1111111111111111",
      rawText: "P<IDNZAMRONI<<MUCHAMAD<<<<<<<<<<<<<<<<<<<<<<\nX4573266<8IDN9208120M34121013573021208000218",
    }) } });

    const result = await googleAiStudioAdapter.recognize(Buffer.from("page-one"), "paspor", {
      apiKey: "test-key",
      mode: "paspor_tanpa_nama",
    });
    const fields = Object.fromEntries(result.fields.map(({ field, value }) => [field, value]));

    expect(fields).toMatchObject({
      nomorPaspor: "X4573266",
      tempatLahir: "MALANG",
      tanggalLahir: "1992-08-12",
      nik: "3573021208920002",
    });
    expect(fields).not.toHaveProperty("namaLengkap");
  });

  it("returns only the explicit endorsement name from page two", async () => {
    generateContent.mockResolvedValueOnce({ response: { text: () => JSON.stringify({
      namaLengkap: "NAMA SETELAH ENDORSEMENT",
      nomorPaspor: "X0000000",
      nik: "1111111111111111",
    }) } });

    const result = await googleAiStudioAdapter.recognize(Buffer.from("page-two"), "paspor", {
      apiKey: "test-key",
      mode: "paspor_endorsement_nama",
    });
    expect(result.fields).toEqual([
      { field: "namaLengkap", value: "NAMA SETELAH ENDORSEMENT", confidence: 0.95 },
    ]);
  });
});
