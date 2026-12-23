"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { SessionGuard } from "@/shared/components/SessionGuard";
import { Shell } from "@/shared/components/layout/Shell";
import { useSession } from "@/shared/hooks/use-session";
import { SplashScreen } from "@/shared/components/layout/SplashScreen";
import { AdminNavigationDiagnostics } from "@/shared/components/AdminNavigationDiagnostics";
import {
  cachedReviewQueue,
  getPendingReviewQueueWarmup,
  warmReviewQueue,
} from "@/shared/lib/invoice-review-queue-cache";
import { loadPaymentReviewTab } from "./pembayaran/laporan/payment-review-tab-loader";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { role, isAuthenticated, isLoading, isAdmin } = useSession();
  const pathname = usePathname();

  useEffect(() => {
    if (
      isLoading ||
      !isAuthenticated ||
      !isAdmin ||
      pathname !== "/admin/dashboard" ||
      cachedReviewQueue !== null ||
      getPendingReviewQueueWarmup()
    ) {
      return;
    }

    let cancelled = false;
    let startTimer: number | null = null;
    let idleTimer: number | null = null;
    let idleHandle: number | null = null;
    const browserWindow = window as Window & {
      requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };

    const startWarmup = () => {
      if (cancelled || window.location.pathname !== "/admin/dashboard") return;
      void warmReviewQueue();
      void loadPaymentReviewTab().catch(() => null);
    };

    startTimer = window.setTimeout(() => {
      if (browserWindow.requestIdleCallback) {
        idleHandle = browserWindow.requestIdleCallback(startWarmup, { timeout: 2_000 });
      } else {
        idleTimer = window.setTimeout(startWarmup, 0);
      }
    }, 900);

    return () => {
      cancelled = true;
      if (startTimer !== null) window.clearTimeout(startTimer);
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      if (idleHandle !== null) browserWindow.cancelIdleCallback?.(idleHandle);
    };
  }, [isAdmin, isAuthenticated, isLoading, pathname]);

  return (
    <SessionGuard requiredRole="admin">
      <AdminNavigationDiagnostics />
      <SplashScreen />
      <Shell role={role ?? "jamaah"}>{children}</Shell>
    </SessionGuard>
  );
}
