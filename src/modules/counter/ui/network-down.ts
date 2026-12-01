"use client";

import { useSyncExternalStore } from "react";
import type { FormState } from "@/shared/ui/form-status";

/**
 * D156 — "the internet is gone although Wi-Fi is up": an online counter action that failed on the network marks this flag,
 * the offline controller reads it and shows the offline panel at once, then probes every 30 s until a call gets through.
 */
let down = false;
const listeners = new Set<() => void>();

export function setNetworkDown(value: boolean): void {
  if (down === value) return;
  down = value;
  listeners.forEach((l) => l());
}

export const isNetworkDown = (): boolean => down;

export const useNetworkDown = (): boolean =>
  useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => down, () => false);

type Action = (state: FormState, data: FormData) => Promise<FormState>;

/** Wrap an action already passed through `withNetworkGuard`: its UNAVAILABLE answer flags the network as down. */
export const signalNetworkDown = (guarded: Action): Action => async (previous, data) => {
  const result = await guarded(previous, data);
  if (result && !result.success && result.error.code === "UNAVAILABLE") setNetworkDown(true);
  return result;
};
