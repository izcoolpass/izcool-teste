import { Bell } from "lucide-react";
import Link from "next/link";
import { PENDING_ROUTE } from "@/shared/config/navigation";

/** D145 — the member shell's bell: icon plus the unread number, one 44px link to the inbox. */
export function NotificationBell({ count }: { count: number }) {
  return (
    <Link
      href={PENDING_ROUTE.unreadNotifications}
      aria-label={count > 0 ? `Avisos, ${count} ${count === 1 ? "não lido" : "não lidos"}` : "Avisos"}
      className="relative inline-flex h-11 min-w-11 items-center justify-center gap-1 rounded-control px-2 text-foreground no-underline hover:bg-subtle"
    >
      <Bell aria-hidden className="size-6" />
      {count > 0 ? <span aria-hidden className="tabular inline-grid h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1.5 text-[11px] leading-none font-bold text-white">{count > 9 ? "9+" : count}</span> : null}
    </Link>
  );
}
