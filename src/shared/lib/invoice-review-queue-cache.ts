"use client";

export interface InvoiceReviewQueuePayload {
  data: any[];
  registrationsAwaitingInvoice: any[];
}

// Keep the large queue in memory only; never serialize it to browser storage.
export let cachedReviewQueue: any[] | null = null;
let cachedRegistrationsAwaitingInvoice: any[] = [];
let cachedAt = 0;
let cacheSource: "warmup" | "route" | null = null;
let pendingReviewQueueWarmup: Promise<InvoiceReviewQueuePayload | null> | null = null;

export function setCachedReviewQueue(
  data: any[],
  registrationsAwaitingInvoice: any[] = [],
  source: "warmup" | "route" = "route"
) {
  cachedReviewQueue = data;
  cachedRegistrationsAwaitingInvoice = registrationsAwaitingInvoice;
  cachedAt = Date.now();
  cacheSource = source;
}

export function getInitialReviewQueue(): any[] {
  return cachedReviewQueue ?? [];
}

export function getInitialReviewRegistrations(): any[] {
  return cachedRegistrationsAwaitingInvoice;
}

export function getPendingReviewQueueWarmup() {
  return pendingReviewQueueWarmup;
}

export function hasFreshReviewQueueWarmup(maxAgeMs = 20_000): boolean {
  return cacheSource === "warmup" && Date.now() - cachedAt <= maxAgeMs;
}

/** Fetches only the invoice review queue, without blocking the calling page. */
export function warmReviewQueue(): Promise<InvoiceReviewQueuePayload | null> {
  if (cachedReviewQueue !== null) {
    return Promise.resolve({
      data: cachedReviewQueue,
      registrationsAwaitingInvoice: cachedRegistrationsAwaitingInvoice,
    });
  }
  if (pendingReviewQueueWarmup) return pendingReviewQueueWarmup;

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15_000);
  let request: Promise<InvoiceReviewQueuePayload | null>;

  request = fetch("/api/pembayaran/review?status=all", {
    cache: "no-store",
    signal: controller.signal,
  })
    .then(async (response) => {
      if (!response.ok) return null;
      const json = await response.json();
      if (!Array.isArray(json?.data)) return null;

      const payload: InvoiceReviewQueuePayload = {
        data: json.data,
        registrationsAwaitingInvoice: Array.isArray(json.registrationsAwaitingInvoice)
          ? json.registrationsAwaitingInvoice
          : [],
      };
      setCachedReviewQueue(payload.data, payload.registrationsAwaitingInvoice, "warmup");
      return payload;
    })
    .catch(() => null)
    .finally(() => {
      window.clearTimeout(timeout);
      if (pendingReviewQueueWarmup === request) pendingReviewQueueWarmup = null;
    });

  pendingReviewQueueWarmup = request;
  return request;
}
