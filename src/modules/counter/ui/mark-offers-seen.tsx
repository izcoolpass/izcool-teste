"use client";

import { useEffect, useRef } from "react";

/** D166 — tells the server the attendant opened the page. An effect, not the render: a prefetched page was not read. */
export function MarkOffersSeen({ action }: { action: () => Promise<unknown> }) {
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    // Only the menu mark depends on it: a failure just leaves the mark for the next visit.
    action().catch(() => undefined);
  }, [action]);
  return null;
}
