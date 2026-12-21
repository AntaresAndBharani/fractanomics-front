import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MOBILE_MEDIA_QUERY, useIsMobile } from "./useIsMobile";

describe("useIsMobile", () => {
  const originalMatchMedia = window.matchMedia;

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it("returns false when viewport is wider than 767px", () => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    const { result } = renderHook(() => useIsMobile());
    expect(result.current).toBe(false);
    expect(window.matchMedia).toHaveBeenCalledWith(MOBILE_MEDIA_QUERY);
  });

  it("returns true on mobile viewport and reacts to media query changes", () => {
    let matches = true;
    let changeHandler: (() => void) | null = null;

    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      get matches() {
        return query === MOBILE_MEDIA_QUERY ? matches : false;
      },
      media: query,
      onchange: null,
      addEventListener: vi.fn((event: string, cb: () => void) => {
        if (event === "change") changeHandler = cb;
      }),
      removeEventListener: vi.fn((event: string, cb: () => void) => {
        if (event === "change" && changeHandler === cb) changeHandler = null;
      }),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    const { result, unmount } = renderHook(() => useIsMobile());
    expect(result.current).toBe(true);

    act(() => {
      matches = false;
      changeHandler?.();
    });
    expect(result.current).toBe(false);

    unmount();
    expect(changeHandler).toBeNull();
  });

  it("supports legacy addListener / removeListener fallback", () => {
    let matches = false;
    let legacyListener: (() => void) | null = null;

    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      get matches() {
        return query === MOBILE_MEDIA_QUERY ? matches : false;
      },
      media: query,
      onchange: null,
      addListener: vi.fn((cb: () => void) => {
        legacyListener = cb;
      }),
      removeListener: vi.fn((cb: () => void) => {
        if (legacyListener === cb) legacyListener = null;
      }),
      dispatchEvent: vi.fn(),
    }));

    const { result, unmount } = renderHook(() => useIsMobile());
    expect(result.current).toBe(false);

    act(() => {
      matches = true;
      legacyListener?.();
    });
    expect(result.current).toBe(true);

    unmount();
    expect(legacyListener).toBeNull();
  });
});
