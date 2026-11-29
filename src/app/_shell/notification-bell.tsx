import { Bell } from "lucide-react";
import Link from "next/link";
import { PENDING_ROUTE } from "@/shared/config/navigation";
import { CountBubble } from "@/shared/ui/badge";

/** D145 — the member shell's bell: icon plus the unread number, one 44px link to the inbox. */
export function NotificationBell({ count }: { count: number }) {
  return (
    <Link
      href={PENDING_ROUTE.unreadNotifications}
      aria-label={count > 0 ? `Avisos, ${count} ${count === 1 ? "não lido" : "não lidos"}` : "Avisos"}
      className="relative inline-flex h-11 min-w-11 items-center justify-center gap-1 rounded-control px-2 text-foreground no-underline hover:bg-subtle"
    >
      <Bell aria-hidden className="size-6" />
      <CountBubble count={count} />
    </Link>
  );
}
