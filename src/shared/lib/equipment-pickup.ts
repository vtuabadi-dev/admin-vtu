export type EquipmentSifat = "UMUM_WAJIB" | "PAKET_STANDAR" | "ADDON_KHUSUS";
export const SERAGAM_JADI_SEWING_FEE_IDR = 100_000;

type PackageVariant = {
  clusterName?: unknown;
  variantName?: unknown;
  isTanpaPerlengkapan?: unknown;
  perlengkapan?: unknown;
};

type InvoiceLike = {
  status?: unknown;
  jamaahId?: unknown;
  items?: Array<{
    status?: unknown;
    kategori?: unknown;
    deskripsi?: unknown;
    qty?: unknown;
  }>;
};

type GroupMemberIdentity = { id: string; tokens: string[] };

export function packageIncludesStandardEquipment(
  hotelOptions: unknown,
  selectedVariantName?: string | null,
  fallbackStatus?: string | null
): boolean {
  let parsedOptions = hotelOptions;
  if (typeof parsedOptions === "string") {
    try {
      parsedOptions = JSON.parse(parsedOptions);
    } catch {
      parsedOptions = [];
    }
  }
  const variants = Array.isArray(parsedOptions) ? (parsedOptions as PackageVariant[]) : [];
  const selected = selectedVariantName?.trim().toLocaleLowerCase();
  const variant = selected
    ? variants.find((candidate) => {
        const names = [candidate.clusterName, candidate.variantName]
          .filter((value): value is string => typeof value === "string")
          .map((value) => value.trim().toLocaleLowerCase());
        return names.some((name) => name === selected || selected.includes(name));
      })
    : undefined;

  if (variant) {
    return !(variant.isTanpaPerlengkapan === true || variant.perlengkapan === "EXCLUDE");
  }

  // Older registration requests sometimes encoded the choice only in the label.
  if (selected?.includes("tanpa perlengkapan")) return false;
  return fallbackStatus !== "TANPA";
}

export function hasActiveEquipmentAddon(
  invoices: InvoiceLike[],
  jamaahId: string,
  equipmentIdentifiers: string[] = [],
  groupMembers: GroupMemberIdentity[] = [],
  groupSize = 1
): boolean {
  return invoices.some((invoice) => {
    if (invoice.status === "cancelled") return false;
    if (invoice.jamaahId && invoice.jamaahId !== jamaahId) return false;
    return (invoice.items || []).some((item) => {
      if (item.status === "cancelled") return false;
      const text = `${String(item.kategori || "")} ${String(item.deskripsi || "")}`.toLocaleLowerCase();
      const describesEquipment = /perlengkapan|equipment|koper|seragam|ihram/.test(text) ||
        equipmentIdentifiers.some((identifier) => {
          const normalized = identifier.trim().toLocaleLowerCase();
          return normalized.length >= 3 && text.includes(normalized);
        });
      if (!describesEquipment) return false;
      if (invoice.jamaahId === jamaahId) return true;

      const mentionedMemberIds = groupMembers
        .filter((member) => member.tokens.some((token) => token.trim().length >= 3 && text.includes(token.trim().toLocaleLowerCase())))
        .map((member) => member.id);
      if (mentionedMemberIds.length > 0) return mentionedMemberIds.includes(jamaahId);
      return Number(item.qty) >= Math.max(1, groupSize);
    });
  });
}

export function isEquipmentItemEligible(
  sifat: EquipmentSifat | string | undefined,
  packageIncludesEquipment: boolean,
  hasAddon: boolean
): boolean {
  if (sifat === "UMUM_WAJIB") return true;
  if (sifat === "PAKET_STANDAR") return packageIncludesEquipment;
  if (sifat === "ADDON_KHUSUS") return hasAddon;
  return false;
}

export function isEquipmentItemForJamaah(
  genderTarget: "ALL" | "LAKI_LAKI" | "PEREMPUAN" | string | undefined,
  jenisKelamin: string | undefined
): boolean {
  const isFemale = (jenisKelamin || "").toLocaleUpperCase().includes("P");
  if (isFemale && genderTarget === "LAKI_LAKI") return false;
  if (!isFemale && genderTarget === "PEREMPUAN") return false;
  return true;
}

export function deriveEquipmentPickupStatus(input: {
  packageIncludesEquipment: boolean;
  hasAddon: boolean;
  itemStatuses: Array<"SUDAH" | "BELUM">;
}): "TANPA" | "BELUM_AMBIL" | "SEBAGIAN" | "SUDAH_AMBIL" {
  if (!input.packageIncludesEquipment && !input.hasAddon) return "TANPA";
  const total = input.itemStatuses.length;
  const taken = input.itemStatuses.filter((status) => status === "SUDAH").length;
  if (total > 0 && taken === total) return "SUDAH_AMBIL";
  if (taken > 0) return "SEBAGIAN";
  return "BELUM_AMBIL";
}

export function calculateInvoiceItemAmount(qty: number, hargaSatuan: number): number {
  if (!Number.isInteger(qty) || !Number.isInteger(hargaSatuan) || qty < 0 || hargaSatuan < 0) {
    throw new Error("Qty dan harga satuan harus berupa angka non-negatif");
  }
  return qty * hargaSatuan;
}

export function isReadyMadeUniformSelection(input: {
  isUniform: boolean;
  status: string;
  sizeCode?: string | null;
}): boolean {
  return input.isUniform && input.status === "SUDAH" && Boolean(input.sizeCode) && input.sizeCode !== "KAIN";
}

export function getDefaultUniformSizeCode(sizeCodes: string[]): string | undefined {
  return sizeCodes.includes("KAIN") ? "KAIN" : undefined;
}
