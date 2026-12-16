"use client";

import { SessionGuard } from "@/shared/components/SessionGuard";
import { Shell } from "@/shared/components/layout/Shell";
import { useSession } from "@/shared/hooks/use-session";
import { SplashScreen } from "@/shared/components/layout/SplashScreen";
import { AdminNavigationDiagnostics } from "@/shared/components/AdminNavigationDiagnostics";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { role } = useSession();

  return (
    <SessionGuard requiredRole="admin">
      <AdminNavigationDiagnostics />
      <SplashScreen />
      <Shell role={role ?? "jamaah"}>{children}</Shell>
    </SessionGuard>
  );
}
