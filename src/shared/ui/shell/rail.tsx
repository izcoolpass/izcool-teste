"use client";

import { createContext, useContext, type DOMAttributes, type ReactElement, type ReactNode } from "react";
import { Focusable, Tooltip as AriaTooltip, TooltipTrigger } from "react-aria-components";

/** True only inside the desktop sidebar while it is collapsed; the mobile drawer never sees it. */
export const RailCollapsed = createContext(false);

export const useRailCollapsed = (): boolean => useContext(RailCollapsed);

/** Ink bubble to the right of a rail control (same look as the shared Tooltip). The child must be a react-aria control or a `Focusable`. */
export function RailTooltip({ label, children }: { label: ReactNode; children: ReactElement }) {
  return (
    <TooltipTrigger delay={300}>
      {children}
      <AriaTooltip placement="right" offset={10} className="z-(--z-popover) max-w-60 rounded-md bg-neutral-950 px-2.5 py-1.5 text-xs font-medium text-white shadow-md">
        {label}
      </AriaTooltip>
    </TooltipTrigger>
  );
}

/**
 * In the collapsed rail a link shows only its icon (the label stays as its accessible name), so a
 * tooltip names it on hover and focus. Outside the collapsed rail the link renders as is.
 */
export function RailTip({ label, children }: { label: string; children: ReactElement }) {
  if (!useRailCollapsed()) return children;
  return (
    <RailTooltip label={label}>
      {/* Focusable hands the trigger props and ref to the link; next/link forwards both to its <a>. */}
      <Focusable>{children as ReactElement<DOMAttributes<Element>, string>}</Focusable>
    </RailTooltip>
  );
}
