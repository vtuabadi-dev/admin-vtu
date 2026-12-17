"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

const STORAGE_KEY = "vtu_admin_nav_diagnostics";
const ENABLE_KEY = "vtu_admin_nav_diagnostics_enabled";
const MAX_ENTRIES = 40;
const NAVIGATION_TIMEOUT_MS = 8_000;

type DiagnosticEntry = {
  at: string;
  type: string;
  from?: string;
  to?: string;
  status?: number | null;
  durationMs?: number;
  bytes?: number;
  message?: string;
};

type PendingNavigation = {
  from: string;
  to: string;
  startedAt: number;
};

function safePath(value: string): string {
  try {
    return new URL(value, window.location.origin).pathname;
  } catch {
    return (value.split(/[?#]/, 1)[0] ?? value).slice(0, 180);
  }
}

function readEntries(): DiagnosticEntry[] {
  try {
    const value = sessionStorage.getItem(STORAGE_KEY);
    const parsed = value ? JSON.parse(value) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function record(entry: Omit<DiagnosticEntry, "at">): void {
  const next = [...readEntries(), { ...entry, at: new Date().toISOString() }].slice(-MAX_ENTRIES);
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Diagnostics must never interfere with navigation when browser storage is unavailable.
  }
  console.info("[admin-nav-diagnostic]", entry.type, entry);
}

function sanitizedMessage(value: unknown): string {
  const message = value instanceof Error ? `${value.name}: ${value.message}` : String(value);
  return message
    .replace(/https?:\/\/[^\s"'`]+/gi, (url) => safePath(url))
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, "[redacted]")
    .slice(0, 300);
}

export function AdminNavigationDiagnostics() {
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  const pendingRef = useRef<PendingNavigation | null>(null);
  const timeoutRef = useRef<number | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("navDebug") === "1") {
      try {
        sessionStorage.setItem(ENABLE_KEY, "1");
      } catch {}
    }

    let enabled = false;
    try {
      enabled = sessionStorage.getItem(ENABLE_KEY) === "1";
    } catch {}
    if (!enabled) return;

    const savedPending = (() => {
      try {
        const value = sessionStorage.getItem(`${STORAGE_KEY}:pending`);
        return value ? (JSON.parse(value) as PendingNavigation) : null;
      } catch {
        return null;
      }
    })();

    record({ type: "page_ready", to: window.location.pathname });

    if (savedPending) {
      if (window.location.pathname === savedPending.to) {
        record({
          type: "document_navigation_completed",
          from: savedPending.from,
          to: savedPending.to,
          durationMs: Date.now() - savedPending.startedAt,
        });
      } else {
        record({
          type: "document_navigation_unexpected_path",
          from: savedPending.from,
          to: savedPending.to,
          message: `Loaded ${window.location.pathname}`,
        });
      }
      try {
        sessionStorage.removeItem(`${STORAGE_KEY}:pending`);
      } catch {}
    }

    const handleClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(target instanceof HTMLAnchorElement)) return;

      let destination: URL;
      try {
        destination = new URL(target.href, window.location.href);
      } catch {
        return;
      }
      if (destination.origin !== window.location.origin || !destination.pathname.startsWith("/admin")) return;

      const from = window.location.pathname;
      const to = destination.pathname;
      record({ type: "menu_click", from, to });
      if (from === to) return;

      const pending = { from, to, startedAt: Date.now() };
      pendingRef.current = pending;
      try {
        sessionStorage.setItem(`${STORAGE_KEY}:pending`, JSON.stringify(pending));
      } catch {}

      if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current);
      timeoutRef.current = window.setTimeout(() => {
        if (pendingRef.current !== pending) return;
        record({
          type: "navigation_timeout",
          from: pending.from,
          to: pending.to,
          durationMs: Date.now() - pending.startedAt,
        });
        pendingRef.current = null;
      }, NAVIGATION_TIMEOUT_MS);
    };

    const handleError = (event: ErrorEvent) => {
      const target = event.target;
      if (target instanceof HTMLScriptElement || target instanceof HTMLLinkElement) {
        const resourceUrl = target instanceof HTMLScriptElement ? target.src : target.href;
        record({
          type: "resource_error",
          from: window.location.pathname,
          to: resourceUrl ? safePath(resourceUrl) : undefined,
          message: target instanceof HTMLScriptElement ? "script_load_failed" : "stylesheet_load_failed",
        });
        return;
      }
      record({
        type: "javascript_error",
        from: window.location.pathname,
        message: sanitizedMessage(event.error ?? event.message),
      });
    };

    const handleRejection = (event: PromiseRejectionEvent) => {
      record({
        type: "unhandled_rejection",
        from: window.location.pathname,
        message: sanitizedMessage(event.reason),
      });
    };

    let resourceObserver: PerformanceObserver | undefined;
    let longTaskObserver: PerformanceObserver | undefined;
    if (typeof PerformanceObserver !== "undefined") {
      try {
        resourceObserver = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (!(entry instanceof PerformanceResourceTiming)) continue;
            const url = new URL(entry.name, window.location.origin);
            const isRsc = url.searchParams.has("_rsc");
            const isApi = url.pathname.startsWith("/api/");
            const isNextAsset = url.pathname.startsWith("/_next/static/");
            if (!isRsc && !isApi && !isNextAsset) continue;
            const responseStatus = (entry as PerformanceResourceTiming & { responseStatus?: number }).responseStatus;
            if (!isRsc && (!responseStatus || responseStatus < 400)) continue;
            record({
              type: isRsc ? "rsc_response" : "resource_response",
              from: pathnameRef.current,
              to: url.pathname,
              status: typeof responseStatus === "number" ? responseStatus : null,
              durationMs: Math.round(entry.duration),
              bytes: entry.transferSize || undefined,
            });
          }
        });
        resourceObserver.observe({ type: "resource", buffered: true });
      } catch {
        resourceObserver = undefined;
      }

      try {
        longTaskObserver = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (entry.duration < 100) continue;
            record({
              type: "long_task",
              from: pathnameRef.current,
              durationMs: Math.round(entry.duration),
            });
          }
        });
        longTaskObserver.observe({ type: "longtask", buffered: true });
      } catch {
        longTaskObserver = undefined;
      }
    }

    document.addEventListener("click", handleClick, true);
    window.addEventListener("error", handleError, true);
    window.addEventListener("unhandledrejection", handleRejection);
    (window as Window & { __vtuAdminNavDiagnostics?: () => DiagnosticEntry[] }).__vtuAdminNavDiagnostics = readEntries;

    return () => {
      document.removeEventListener("click", handleClick, true);
      window.removeEventListener("error", handleError, true);
      window.removeEventListener("unhandledrejection", handleRejection);
      resourceObserver?.disconnect();
      longTaskObserver?.disconnect();
      if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current);
      delete (window as Window & { __vtuAdminNavDiagnostics?: () => DiagnosticEntry[] }).__vtuAdminNavDiagnostics;
    };
  }, []);

  useEffect(() => {
    pathnameRef.current = pathname;
    const pending = pendingRef.current;
    if (!pending || pathname !== pending.to) return;

    record({
      type: "route_committed",
      from: pending.from,
      to: pathname,
      durationMs: Date.now() - pending.startedAt,
    });
    pendingRef.current = null;
    if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current);
    timeoutRef.current = null;
    try {
      sessionStorage.removeItem(`${STORAGE_KEY}:pending`);
    } catch {}
  }, [pathname]);

  return null;
}
