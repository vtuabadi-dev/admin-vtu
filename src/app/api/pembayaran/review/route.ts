import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { checkServerPermission } from "@/shared/lib/rbac-utils";
import { pembayaranRepo } from "@/server/repositories";

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  const perm = checkServerPermission(session, "pembayaran", "approve");
  if (!perm.allowed) return NextResponse.json({ success: false, message: perm.reason }, { status: 403 });

  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status") || undefined;

    // Fire-and-forget sync — don't block the read response
    pembayaranRepo.syncPendingRegistrations().catch((err) => {
      console.warn("[review-api] Background sync error:", err);
    });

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
