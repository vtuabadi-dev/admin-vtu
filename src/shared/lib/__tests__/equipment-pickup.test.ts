import { describe, expect, it } from "vitest";
import {
  calculateInvoiceItemAmount,
  deriveEquipmentPickupStatus,
  hasActiveEquipmentAddon,
  getDefaultUniformSizeCode,
  isEquipmentItemForJamaah,
  isEquipmentItemEligible,
  isReadyMadeUniformSelection,
  packageIncludesStandardEquipment,
  SERAGAM_JADI_SEWING_FEE_IDR,
} from "../equipment-pickup";

describe("equipment pickup contract", () => {
  it("resolves the selected package variant from hotelOptions", () => {
    expect(packageIncludesStandardEquipment([
      { clusterName: "Reguler Tanpa Perlengkapan", isTanpaPerlengkapan: true, perlengkapan: "EXCLUDE" },
      { clusterName: "Reguler Plus Perlengkapan", isTanpaPerlengkapan: false, perlengkapan: "INCLUDE" },
    ], "Reguler Tanpa Perlengkapan")).toBe(false);
    expect(packageIncludesStandardEquipment([
      { variantName: "Plus Perlengkapan", perlengkapan: "INCLUDE" },
    ], "Plus Perlengkapan")).toBe(true);
    expect(packageIncludesStandardEquipment([], undefined, "TANPA")).toBe(false);
  });

  it("only opens add-on items for an active, non-cancelled equipment invoice item", () => {
    expect(hasActiveEquipmentAddon([
      { status: "cancelled", items: [{ status: "active", deskripsi: "Perlengkapan tambahan", qty: 1 }] },
      { status: "active", items: [{ status: "cancelled", kategori: "perlengkapan" }] },
      { status: "active", jamaahId: "other", items: [{ status: "active", deskripsi: "Koper", qty: 1 }] },
      { status: "active", jamaahId: "p1", items: [{ status: "active", kategori: "tambahan", deskripsi: "Perlengkapan tambahan", qty: 1 }] },
    ], "p1")).toBe(true);
    expect(hasActiveEquipmentAddon([
      { status: "active", jamaahId: "other", items: [{ status: "active", deskripsi: "Koper" }] },
    ], "p1")).toBe(false);
    expect(hasActiveEquipmentAddon([
      { status: "active", items: [{ status: "active", deskripsi: "Tas Kabin 20L", qty: 1 }] },
    ], "p1", ["Tas Kabin"])).toBe(true);
    const partialGroupItem = [{ status: "active", items: [{ status: "active", kategori: "tambahan", deskripsi: "Perlengkapan tambahan", qty: 1 }] }];
    const members = [{ id: "p1", tokens: ["Alya"] }, { id: "p2", tokens: ["Budi"] }];
    expect(hasActiveEquipmentAddon(partialGroupItem, "p1", [], members, 2)).toBe(false);
    expect(hasActiveEquipmentAddon([
      { status: "active", items: [{ status: "active", deskripsi: "Perlengkapan tambahan Alya", qty: 1 }] },
    ], "p1", [], members, 2)).toBe(true);
    expect(hasActiveEquipmentAddon([
      { status: "active", items: [{ status: "active", deskripsi: "Perlengkapan tambahan Budi", qty: 1 }] },
    ], "p1", [], members, 2)).toBe(false);
  });

  it("applies universal, package, and add-on eligibility separately", () => {
    expect(isEquipmentItemEligible("UMUM_WAJIB", false, false)).toBe(true);
    expect(isEquipmentItemEligible("PAKET_STANDAR", false, true)).toBe(false);
    expect(isEquipmentItemEligible("ADDON_KHUSUS", false, false)).toBe(false);
    expect(isEquipmentItemEligible("ADDON_KHUSUS", false, true)).toBe(true);
  });

  it("filters equipment by jamaah gender", () => {
    expect(isEquipmentItemForJamaah("PEREMPUAN", "P")).toBe(true);
    expect(isEquipmentItemForJamaah("LAKI_LAKI", "P")).toBe(false);
    expect(isEquipmentItemForJamaah("LAKI_LAKI", "L")).toBe(true);
  });

  it("derives the main status and preserves TANPA without an add-on", () => {
    expect(deriveEquipmentPickupStatus({ packageIncludesEquipment: false, hasAddon: false, itemStatuses: ["SUDAH"] })).toBe("TANPA");
    expect(deriveEquipmentPickupStatus({ packageIncludesEquipment: false, hasAddon: true, itemStatuses: ["BELUM", "SUDAH"] })).toBe("SEBAGIAN");
    expect(deriveEquipmentPickupStatus({ packageIncludesEquipment: true, hasAddon: false, itemStatuses: ["SUDAH"] })).toBe("SUDAH_AMBIL");
    expect(deriveEquipmentPickupStatus({ packageIncludesEquipment: true, hasAddon: false, itemStatuses: ["BELUM"] })).toBe("BELUM_AMBIL");
  });

  it("calculates invoice line amounts from quantity and unit price", () => {
    expect(calculateInvoiceItemAmount(3, 125_000)).toBe(375_000);
    expect(() => calculateInvoiceItemAmount(-1, 100)).toThrow();
  });

  it("charges the sewing fee only for a taken ready-made uniform", () => {
    expect(SERAGAM_JADI_SEWING_FEE_IDR).toBe(100_000);
    expect(isReadyMadeUniformSelection({ isUniform: true, status: "SUDAH", sizeCode: "L" })).toBe(true);
    expect(isReadyMadeUniformSelection({ isUniform: true, status: "SUDAH", sizeCode: "KAIN" })).toBe(false);
    expect(isReadyMadeUniformSelection({ isUniform: true, status: "BELUM", sizeCode: "L" })).toBe(false);
    expect(isReadyMadeUniformSelection({ isUniform: false, status: "SUDAH", sizeCode: "L" })).toBe(false);
  });

  it("defaults an unselected uniform to the no-sewing KAIN entitlement", () => {
    expect(getDefaultUniformSizeCode(["S", "M", "KAIN"])).toBe("KAIN");
    expect(getDefaultUniformSizeCode(["S", "M"])).toBeUndefined();
  });
});
