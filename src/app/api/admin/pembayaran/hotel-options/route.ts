import { NextResponse } from "next/server";
import { auth } from "@/server/auth";
import { getMasterHotels } from "@/server/actions/api";
import { checkServerPermission } from "@/shared/lib/rbac-utils";

export async function GET() {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
  }
  const permission = checkServerPermission(session, "pembayaran", "view");
  if (!permission.allowed) {
    return NextResponse.json({ success: false, message: permission.reason }, { status: 403 });
  }
  const data = await getMasterHotels();
  return NextResponse.json({ success: true, data });
}
