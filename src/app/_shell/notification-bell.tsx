import { Bell } from "lucide-react";
import Link from "next/link";
import type { Route } from "next";
import { CountBubble } from "@/shared/ui/badge";

/** D145/D155 — the shell's bell (member, and the top bar of the staff areas): icon plus the unread number, one 44px link to the inbox. */
export function NotificationBell({ count, href }: { count: number; href: Route }) {
  return (
    <Link
      href={href}
      aria-label={count > 0 ? `Avisos, ${count} ${count === 1 ? "não lido" : "não lidos"}` : "Avisos"}
      className="relative inline-flex h-11 min-w-11 items-center justify-center gap-1 rounded-control px-2 text-foreground no-underline hover:bg-subtle"
    >
      <Bell aria-hidden className="size-6" />
      <CountBubble count={count} />
    </Link>
  );
}
