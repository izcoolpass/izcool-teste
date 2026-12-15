"use client";

import { useEffect } from "react";
import type { Result } from "@/shared/kernel/result";
import { toast } from "./toast-store";

/** A dialog that closes and opens again mounts the form with its old result: each result toasts once. */
const shown = new WeakSet<object>();

/** D164 — every refused form also toasts, so the person sees it when the message is off screen. The alert or the field explains. */
export function ErrorToast({ state, title, description }: { state: Result<unknown>; title: string; description?: string }) {
  useEffect(() => {
    if (state.success || shown.has(state)) return;
    shown.add(state);
    // The inline alert (or the field error) already speaks: a spoken toast would say it twice.
    toast.error(title, { silent: true, ...(description ? { description } : {}) });
  }, [state, title, description]);
  return null;
}
