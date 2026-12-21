import { useEffect, useState } from "react";

export const MOBILE_MEDIA_QUERY = "(max-width: 767px)";

function readMatches(query: string): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return Boolean(window.matchMedia(query)?.matches);
}

/**
 * Tracks whether the viewport matches the mobile shell breakpoint (< 768px / below Tailwind `md`).
 * Defaults to `false` when `window.matchMedia` is unavailable so desktop tests and SSR stay unchanged.
 */
export function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    readMatches(MOBILE_MEDIA_QUERY)
  );

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return undefined;
    }
    const mql = window.matchMedia(MOBILE_MEDIA_QUERY);
    if (!mql) return undefined;
    const update = () => setIsMobile(mql.matches);
    update();
    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", update);
      return () => mql.removeEventListener("change", update);
    }
    mql.addListener?.(update);
    return () => mql.removeListener?.(update);
  }, []);

  return isMobile;
}
