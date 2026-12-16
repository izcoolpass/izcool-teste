"use client";

import { useEffect } from "react";
import { useReloadOnBrokenLoad } from "@/shared/ui/stale-files";

/** Registers /sw.js (D92) in production builds only; dev keeps hot reload free of a worker. Also recovers a page that opened with a file missing. */
export function ServiceWorker() {
  useReloadOnBrokenLoad();
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
  }, []);
  return null;
}
