"use client";

import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { cn } from "./cn";
import { toastStore, type ToastItem, type ToastTone } from "./toast-store";

const TONE: Record<ToastTone, { box: string; accent: string; icon: ReactNode }> = {
  success: { box: "bg-approved-bg border-approved-fill/35", accent: "text-approved", icon: <CircleCheck aria-hidden /> },
  error: { box: "bg-denied-bg border-red-500/45", accent: "text-denied", icon: <CircleAlert aria-hidden /> },
  warning: { box: "bg-warning-bg border-orange-400/45", accent: "text-warning", icon: <TriangleAlert aria-hidden /> },
  info: { box: "bg-brand-soft border-brand/25", accent: "text-brand-soft-foreground", icon: <Info aria-hidden /> },
};

const EMPTY: readonly ToastItem[] = [];

function ToastCard({ item }: { item: ToastItem }) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const remaining = useRef(item.durationMs);
  const startedAt = useRef(0);
  const held = useRef({ hover: false, focus: false });

  // Idempotent: hover and focus can both pause, and only the first pause may spend time.
  const resume = () => {
    if (timer.current !== undefined || held.current.hover || held.current.focus) return;
    startedAt.current = Date.now();
    timer.current = setTimeout(() => toastStore.dismiss(item.id), Math.max(remaining.current, 0));
  };
  const pause = () => {
    if (timer.current === undefined) return;
    clearTimeout(timer.current);
    timer.current = undefined;
    remaining.current -= Date.now() - startedAt.current;
  };
  const hold = (kind: "hover" | "focus", on: boolean) => {
    held.current[kind] = on;
    if (on) pause();
    else resume();
  };

  useEffect(() => {
    resume();
    // Reset the handle too: StrictMode mounts twice, and resume() skips while a handle is set.
    return () => {
      clearTimeout(timer.current);
      timer.current = undefined;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the timer is bound to this toast's lifetime
  }, []);

  const tone = TONE[item.tone];
  return (
    <li
      onMouseEnter={() => hold("hover", true)}
      onMouseLeave={() => hold("hover", false)}
      onFocus={() => hold("focus", true)}
      onBlur={() => hold("focus", false)}
      className={cn("pointer-events-auto flex items-start gap-3 rounded-card border py-3.5 pr-3 pl-4 text-body-md text-foreground shadow-md", tone.box)}
    >
      <span className={cn("[&_svg]:size-5", tone.accent)}>{tone.icon}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className={cn("font-semibold", tone.accent)}>{item.title}</p>
        {item.description ? <p>{item.description}</p> : null}
      </div>
      {item.action ? (
        <button
          type="button"
          className="h-8 self-center rounded-md bg-muted px-2.5 text-[13px] font-semibold"
          onClick={() => {
            item.action?.onAction();
            toastStore.dismiss(item.id);
          }}
        >
          {item.action.label}
        </button>
      ) : null}
      <button type="button" aria-label="Fechar notificação" onClick={() => toastStore.dismiss(item.id)} className="-mt-1 grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted">
        <X aria-hidden className="size-4" />
      </button>
    </li>
  );
}

/**
 * Mounted once in the root layout. Top-center on phones and tablets, bottom-center from lg up (above the member tab bar, newest nearest the edge), 356px, max 3, pauses on hover/focus (manual § Toast).
 * Screen readers hear the toasts through two persistent live regions (polite, and assertive for
 * errors): a region that already exists announces reliably, a node that appears with its own role does not.
 */
export function Toaster() {
  const items = useSyncExternalStore(toastStore.subscribe, toastStore.getSnapshot, () => EMPTY);
  const spoken = (item: ToastItem) => (
    <p key={item.id}>
      {item.title}
      {item.description ? ` ${item.description}` : ""}
    </p>
  );
  return (
    <>
      <div role="status" aria-live="polite" aria-atomic="false" className="sr-only">
        {items.filter((t) => t.tone !== "error" && !t.silent).map(spoken)}
      </div>
      <div role="alert" aria-live="assertive" aria-atomic="false" className="sr-only">
        {items.filter((t) => t.tone === "error" && !t.silent).map(spoken)}
      </div>
      {/* The attribute keeps a toast clickable over an open dialog, and a click on it never closes the dialog. */}
      <ol
        data-react-aria-top-layer="true"
        aria-label="Notificações"
        className="pointer-events-none fixed top-[calc(16px+env(safe-area-inset-top,0px))] left-1/2 z-(--z-toast) flex w-[min(356px,calc(100vw-32px))] -translate-x-1/2 flex-col gap-2 lg:top-auto lg:bottom-24 lg:flex-col-reverse"
      >
        {items.map((item) => (
          <ToastCard key={item.id} item={item} />
        ))}
      </ol>
    </>
  );
}
