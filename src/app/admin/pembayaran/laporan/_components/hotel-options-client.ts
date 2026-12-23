export async function fetchInvoiceHotelOptions(signal: AbortSignal) {
  const response = await fetch("/api/admin/pembayaran/hotel-options", { signal });
  if (!response.ok) return null;
  const { data } = await response.json() as { data: { mekkah: string[]; madinah: string[] } };
  return data;
}
