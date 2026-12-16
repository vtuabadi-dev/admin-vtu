import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { GSAPProvider, GSAPLink } from "../GSAPProvider";

const mockPush = vi.fn();
const mockPrefetch = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    prefetch: mockPrefetch,
  }),
}));

describe("GSAPProvider and GSAPLink", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("renders anchor tag with valid href", () => {
    render(
      <GSAPProvider>
        <GSAPLink href="/admin/paket-umroh/generate">Generate Paket</GSAPLink>
      </GSAPProvider>
    );

    const link = screen.getByRole("link", { name: /Generate Paket/i });
    expect(link).toBeInTheDocument();
    expect(link).toHaveAttribute("href", "/admin/paket-umroh/generate");
  });

  it("calls router.prefetch on mouse enter", () => {
    render(
      <GSAPProvider>
        <GSAPLink href="/admin/dashboard">Dashboard</GSAPLink>
      </GSAPProvider>
    );

    const link = screen.getByRole("link", { name: /Dashboard/i });
    fireEvent.mouseEnter(link);

    expect(mockPrefetch).toHaveBeenCalledWith("/admin/dashboard");
  });

  it("calls router.push and triggers transition on click", () => {
    render(
      <GSAPProvider>
        <GSAPLink href="/admin/dashboard">Dashboard</GSAPLink>
      </GSAPProvider>
    );

    const link = screen.getByRole("link", { name: /Dashboard/i });
    fireEvent.click(link);

    expect(mockPush).toHaveBeenCalledWith("/admin/dashboard");
  });

  it("keeps package navigation client-side while the route is still loading", () => {
    const assignMock = vi.fn();
    vi.stubGlobal("location", {
      pathname: "/admin/keberangkatan",
      assign: assignMock,
    });

    render(
      <GSAPProvider>
        <GSAPLink href="/admin/keberangkatan/arsip">Paket Arsip</GSAPLink>
      </GSAPProvider>
    );

    const link = screen.getByRole("link", { name: "Paket Arsip" });
    fireEvent.click(link);

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(mockPush).toHaveBeenCalledWith("/admin/keberangkatan/arsip");
    expect(assignMock).not.toHaveBeenCalled();
  });

  it("allows modifier keys to pass through for opening in new tab", () => {
    render(
      <GSAPProvider>
        <GSAPLink href="/admin/dashboard">Dashboard</GSAPLink>
      </GSAPProvider>
    );

    const link = screen.getByRole("link", { name: /Dashboard/i });
    fireEvent.click(link, { ctrlKey: true });

    // When ctrlKey is pressed, it does not call router.push
    expect(mockPush).not.toHaveBeenCalled();
  });
});
