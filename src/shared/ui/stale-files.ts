import { useEffect } from "react";

const KEY = "izcool:recarregou-em";
const GAP_MS = 60_000;

/** A script of the page did not load: usually the page was open, or opening, while a new version was being published. */
export const isMissingFile = (error: Error): boolean => error.name === "ChunkLoadError";

/** One automatic reload a minute at most, so a file that is really gone shows the error instead of looping. Pure. */
export const mayReload = (last: string | null, now: number): boolean => !(now - Number(last ?? 0) < GAP_MS);

function reloadOnce(): void {
  try {
    if (!mayReload(sessionStorage.getItem(KEY), Date.now())) return;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    return; // No storage, no way to count: the button still reloads.
  }
  window.location.reload();
}

/**
 * Only a full reload brings the missing file back: `reset` would render the same broken page. Nothing typed is lost,
 * since the error screen has already replaced the page.
 */
export function useReloadOnMissingFile(error: Error): void {
  useEffect(() => {
    if (isMissingFile(error)) reloadOnce();
  }, [error]);
}

/**
 * A script already missing when the page opens raises no error for 2 minutes (webpack waits for it), with that part of
 * the page dead meanwhile. This looks once, right after the page loads, so it never reloads under someone typing later.
 */
export function useReloadOnBrokenLoad(): void {
  useEffect(() => {
    const check = () => {
      const files = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
      if (files.some((f) => f.responseStatus === 404 && f.name.includes("/_next/static/"))) reloadOnce();
    };
    if (document.readyState === "complete") return check();
    window.addEventListener("load", check, { once: true });
    return () => window.removeEventListener("load", check);
  }, []);
}
