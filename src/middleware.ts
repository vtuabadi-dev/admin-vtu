import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { checkRateLimit, rateLimitKey, getRateLimitConfig } from "@/server/lib/rate-limit";

const PUBLIC_PATHS = [
  "/login",
  "/forgot-password",
  "/register",
  "/pendaftaran",
  "/buku-tamu",
  "/track",
  "/reset-password",
  "/setup-password",
  "/api/auth",
  "/api/password-reset/request",
  "/api/password-reset/verify",
  "/api/password-reset/complete",
  "/api/health",
  "/api/track",
  "/_next",
  "/api/register",
  "/api/buku-tamu/public",
  "/api/badal-umroh",
  "/api/wakaf-quran",
  "/api/master/harga-layanan",
  "/api/keberangkatan",
  "/api/operational-documents",
  "/api/assets",
];

// API routes accessible to jamaah (own data + notifications + uploads)
const JAMAAH_API_PREFIXES = [
  "/api/notifications",
  "/api/jamaah",
  "/api/dokumen/upload",
  "/api/reset-password",
];

// SUPER_ADMIN-only routes (internal system infrastructure)
const SUPER_ADMIN_ONLY_PREFIXES = [
  "/admin/users",
  "/api/admin/users",
  "/admin/audit-log",
  "/api/audit",
  "/admin/kesehatan-sistem",
  "/admin/maintenance",
  "/api/admin/system-health",
  "/api/admin/backup",
];

function isPublic(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname.startsWith(p));
}

function isJamaahAllowedApi(pathname: string): boolean {
  return JAMAAH_API_PREFIXES.some((p) => pathname.startsWith(p));
}

function addSecurityHeaders(response: NextResponse): NextResponse {
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("X-XSS-Protection", "1; mode=block");
  return response;
}

const STATE_CHANGING_METHODS = ["POST", "PUT", "PATCH", "DELETE"];
const PASSWORD_RESET_API_PATHS = new Set([
  "/api/password-reset/request",
  "/api/password-reset/verify",
  "/api/password-reset/complete",
]);

function validateCsrf(req: NextRequest): boolean {
  // Skip CSRF check for non-mutating methods
  if (!STATE_CHANGING_METHODS.includes(req.method)) return true;

  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");
  const host = req.headers.get("host") ?? "";

  // For same-origin requests from the browser, validate origin
  if (origin) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return true;
    } catch { /* invalid origin URL */ }
  }

  // If no origin (e.g., server-to-server), check referer
  if (referer) {
    try {
      const refererHost = new URL(referer).host;
      if (refererHost === host) return true;
    } catch { /* invalid referer URL */ }
  }

  // Allow if no origin/referer (non-browser clients, API calls)
  if (!origin && !referer) return true;

  return false;
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Rate limit auth POST (login) attempts
  if (pathname === "/api/auth/callback/credentials" && req.method === "POST") {
    const rlKey = rateLimitKey(req);
    const rl = checkRateLimit(rlKey, getRateLimitConfig("auth"));
    if (!rl.allowed) {
      return addSecurityHeaders(
        NextResponse.json({ success: false, message: "Too many login attempts. Try again later." }, { status: 429, headers: { "Retry-After": String(Math.ceil((rl.resetAt - Date.now()) / 1000)) } })
      );
    }
  }

  if (PASSWORD_RESET_API_PATHS.has(pathname) && req.method === "POST") {
    const rl = checkRateLimit(`password-reset:ip:${rateLimitKey(req)}`, {
      windowMs: 15 * 60_000,
      maxRequests: 20,
    });
    if (!rl.allowed) {
      return addSecurityHeaders(
        NextResponse.json(
          { success: false, message: "Terlalu banyak percobaan. Silakan coba lagi nanti." },
          { status: 429, headers: { "Retry-After": String(Math.ceil((rl.resetAt - Date.now()) / 1000)), "Cache-Control": "no-store" } }
        )
      );
    }
  }

  // CSRF validation for state-changing API requests (skip /api/auth — NextAuth handles its own CSRF)
  if (pathname.startsWith("/api/") && !pathname.startsWith("/api/auth") && !validateCsrf(req)) {
    return addSecurityHeaders(
      NextResponse.json({ success: false, message: "Invalid origin" }, { status: 403 })
    );
  }

  // Allow public paths and static assets (images, videos, documents)
  if (isPublic(pathname) || pathname.match(/\.(ico|png|svg|jpg|jpeg|gif|webp|mp4|webm|ogg|mp3|wav|pdf)$/i)) {
    return addSecurityHeaders(NextResponse.next());
  }

  // Read JWT token directly (more reliable than auth() wrapper in Edge Runtime)
  const isSecure = req.nextUrl.protocol === "https:" || !!process.env.VERCEL_URL;
  const token = await getToken({
    req,
    secret: process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || "",
    secureCookie: isSecure,
  });

  // Unauthenticated → redirect to login
  if (!token) {
    const loginUrl = new URL("/login", req.url);
    loginUrl.searchParams.set("callbackUrl", pathname);
    return addSecurityHeaders(NextResponse.redirect(loginUrl));
  }

  const role = token.role as string | undefined;

  // Enforce mustChangePassword redirect for all roles
  const mustChangePassword = token.mustChangePassword as boolean | undefined;
  if (mustChangePassword && !pathname.startsWith("/reset-password") && !pathname.startsWith("/api/")) {
    return addSecurityHeaders(NextResponse.redirect(new URL("/reset-password", req.url)));
  }

  // Jamaah role cannot access admin page routes
  if (pathname.startsWith("/admin") && role === "jamaah") {
    return addSecurityHeaders(NextResponse.redirect(new URL("/login?error=unauthorized", req.url)));
  }

  // Jamaah role cannot access API routes except allowed ones
  if (pathname.startsWith("/api/") && role === "jamaah" && !isJamaahAllowedApi(pathname)) {
    return addSecurityHeaders(NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 }));
  }

  // SUPER_ADMIN-only routes — block non-super-admin
  const isSuperAdminRoute = SUPER_ADMIN_ONLY_PREFIXES.some((p) => pathname.startsWith(p));
  if (isSuperAdminRoute && role !== "super_admin") {
    if (pathname.startsWith("/api/")) {
      return addSecurityHeaders(NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 }));
    }
    return addSecurityHeaders(NextResponse.redirect(new URL("/admin/dashboard?error=access_denied", req.url)));
  }

  return addSecurityHeaders(NextResponse.next());
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
