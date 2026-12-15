/**
 * Minimal toast queue (manual § Toast). Written in-house instead of a library because third-party
 * toasters inject un-nonced <style> tags that the enforced CSP blocks (V07).
 * Pure module: no React, unit-testable.
 */
export type ToastTone = "success" | "error" | "warning" | "info";

export interface ToastAction {
  label: string;
  onAction: () => void;
}

export interface ToastItem {
  id: number;
  tone: ToastTone;
  title: string;
  description?: string | undefined;
  action?: ToastAction | undefined;
  durationMs: number;
  /** Shown but not announced: the page already speaks the same message. */
  silent?: boolean | undefined;
}

export const TOAST_DURATION: Record<ToastTone, number> = { success: 4000, info: 4000, warning: 6000, error: 8000 };
export const MAX_VISIBLE = 3;

type Opts = { description?: string; action?: ToastAction; durationMs?: number; silent?: boolean };
type Listener = (items: readonly ToastItem[]) => void;

export function createToastStore() {
  let items: readonly ToastItem[] = [];
  let nextId = 1;
  const listeners = new Set<Listener>();
  const emit = () => listeners.forEach((l) => l(items));

  function dismiss(id: number) {
    const before = items.length;
    items = items.filter((t) => t.id !== id);
    if (items.length !== before) emit();
  }

  function push(tone: ToastTone, title: string, options: Opts = {}): number {
    const toast: ToastItem = {
      id: nextId++,
      tone,
      title,
      description: options.description,
      action: options.action,
      silent: options.silent,
      // Toasts with an action (undo) stay 6s so there is time to react.
      durationMs: options.durationMs ?? (options.action ? 6000 : TOAST_DURATION[tone]),
    };
    // Newest on top; the oldest beyond the visible limit is dropped.
    items = [toast, ...items].slice(0, MAX_VISIBLE);
    emit();
    return toast.id;
  }

  return {
    push,
    dismiss,
    clear() {
      items = [];
      emit();
    },
    getSnapshot: () => items,
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export const toastStore = createToastStore();

/** `toast.success("Aluno cadastrado.")` — past participle, no "!". */
export const toast = {
  success: (title: string, o?: Opts) => toastStore.push("success", title, o),
  error: (title: string, o?: Opts) => toastStore.push("error", title, o),
  warning: (title: string, o?: Opts) => toastStore.push("warning", title, o),
  info: (title: string, o?: Opts) => toastStore.push("info", title, o),
  dismiss: (id: number) => toastStore.dismiss(id),
};
