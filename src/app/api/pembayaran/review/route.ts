import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { checkServerPermission } from "@/shared/lib/rbac-utils";
import { pembayaranRepo } from "@/server/repositories";

const REGISTRATION_SYNC_COOLDOWN_MS = 30_000;
let lastRegistrationSyncAt = 0;
let registrationSyncInFlight: Promise<void> | null = null;

function scheduleRegistrationSync() {
  if (registrationSyncInFlight || Date.now() - lastRegistrationSyncAt < REGISTRATION_SYNC_COOLDOWN_MS) return;

  lastRegistrationSyncAt = Date.now();
  registrationSyncInFlight = pembayaranRepo
    .syncPendingRegistrations()
    .catch((err) => console.warn("[review-api] Background sync error:", err))
    .finally(() => {
      registrationSyncInFlight = null;
    });
}

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  const perm = checkServerPermission(session, "pembayaran", "approve");
  if (!perm.allowed) return NextResponse.json({ success: false, message: perm.reason }, { status: 403 });

  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status") || undefined;

    if (searchParams.get("summary") === "count") {
      const count = await pembayaranRepo.getPendingReviewQueueCount();
      return NextResponse.json({ success: true, count });
    }

    // Keep this read path lightweight: sync only for the full review queue, with
    // a per-instance single-flight cooldown to avoid duplicate DB work on polling.
    if (!status || status === "all") scheduleRegistrationSync();

    const [data, registrationsAwaitingInvoice] = await Promise.all([
      pembayaranRepo.getReviewQueue(status),
      !status || status === "all"
        ? pembayaranRepo.getRegistrationsAwaitingInvoice()
        : Promise.resolve([]),
    ]);
    const queuedRegistrationCodes = new Set(data.map((entry) => entry.kodeRegistrasi));
    return NextResponse.json({
      success: true,
      data,
      registrationsAwaitingInvoice: registrationsAwaitingInvoice.filter(
        (registration) => !queuedRegistrationCodes.has(registration.kodeRegistrasi)
      ),
    });
  } catch (error) {
    return NextResponse.json({ success: false, message: (error as Error).message }, { status: 500 });
  }
}
