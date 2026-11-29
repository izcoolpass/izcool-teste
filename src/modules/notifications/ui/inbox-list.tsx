import { BellRing, CircleCheck } from "lucide-react";
import Link from "next/link";
import type { Route } from "next";
import { Badge } from "@/shared/ui/badge";
import { cn } from "@/shared/ui/cn";
import { formatDate, formatTime } from "@/shared/ui/format";
import type { FormState } from "@/shared/ui/form-status";
import type { InboxItem } from "../infrastructure/notification-queries";
import { MarkReadButton } from "./mark-read-buttons";

type Action = (state: FormState, data: FormData) => Promise<FormState>;

function Item({ item, markRead }: { item: InboxItem; markRead: Action }) {
  return (
    <li className={cn("flex flex-col gap-3 rounded-card p-4 ring-1 ring-card-ring", item.read ? "bg-card" : "bg-brand-soft")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="font-display text-title-sm font-semibold">{item.title}</h2>
        {item.read ? (
          <Badge icon={<CircleCheck aria-hidden />}>Lida</Badge>
        ) : (
          <Badge tone="info" icon={<BellRing aria-hidden />}>Não lida</Badge>
        )}
      </div>
      <p className="text-body-md">{item.body}</p>
      {item.schoolName ? <p className="text-label-sm text-muted-foreground">{item.schoolName}</p> : null}
      <p className="tabular text-label-sm text-muted-foreground">
        {formatDate(item.createdAt, item.timeZone)}, {formatTime(item.createdAt, item.timeZone)}
      </p>
      {item.link || !item.read ? (
        <div className="flex flex-wrap gap-2">
          {item.link ? (
            <Link href={item.link as Route} className="inline-flex h-11 items-center rounded-control border border-border px-4 font-display text-label-md text-foreground no-underline hover:bg-subtle">
              Abrir
            </Link>
          ) : null}
          {item.read ? null : <MarkReadButton id={item.id} title={item.title} action={markRead} />}
        </div>
      ) : null}
    </li>
  );
}

/** D145 — the account's notices, newest first. Opening the list marks nothing; each notice has its own "Marcar como lida". */
export function InboxList({ items, markRead }: { items: readonly InboxItem[]; markRead: Action }) {
  return (
    <ul aria-label="Avisos" className="flex flex-col gap-3">
      {items.map((item) => (
        <Item key={item.id} item={item} markRead={markRead} />
      ))}
    </ul>
  );
}
