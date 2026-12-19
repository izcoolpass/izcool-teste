import { BellRing, CircleCheck } from "lucide-react";
import type { Route } from "next";
import type { ReactNode } from "react";
import { Badge } from "@/shared/ui/badge";
import { ButtonLink } from "@/shared/ui/button-link";
import { cn } from "@/shared/ui/cn";
import { formatDate, formatTime } from "@/shared/ui/format";
import type { FormState } from "@/shared/ui/form-status";
import type { InboxItem } from "../infrastructure/notification-queries";
import { MarkReadButton } from "./mark-read-buttons";

type Action = (state: FormState, data: FormData) => Promise<FormState>;
/** An inline answer for some kinds (D152 NPS), rendered by the page so this module stays unaware of them. */
type Answer = (item: InboxItem) => ReactNode;

function Item({ item, markRead, answer }: { item: InboxItem; markRead: Action; answer?: Answer }) {
  // D178: this notice names nobody, so the page it opens is the only way to know who it is about.
  const page = item.kind === "counter_photo_refused" ? item.link : null;
  return (
    <li className={cn("flex flex-col gap-3 rounded-card p-4 ring-1 ring-card-ring", item.read ? "bg-card" : "bg-brand-soft")}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="text-title-md">{item.title}</h2>
        {item.read ? (
          <Badge icon={<CircleCheck aria-hidden />}>Lida</Badge>
        ) : (
          <Badge tone="info" icon={<BellRing aria-hidden />}>Não lida</Badge>
        )}
      </div>
      <p className="text-body-md">{item.body}</p>
      {answer?.(item)}
      {item.schoolName ? <p className="text-label-sm text-muted-foreground">{item.schoolName}</p> : null}
      <p className="tabular text-label-sm text-muted-foreground">
        {formatDate(item.createdAt, item.timeZone)}, {formatTime(item.createdAt, item.timeZone)}
      </p>
      {/* No "Abrir" button on the other kinds (owner validation 2026-12-11): the notice text says where to go. */}
      {page || !item.read ? (
        <div className="flex flex-wrap gap-2">
          {page ? <ButtonLink href={page as Route} variant="secondary">Abrir ficha</ButtonLink> : null}
          {item.read ? null : <MarkReadButton id={item.id} title={item.title} action={markRead} />}
        </div>
      ) : null}
    </li>
  );
}

/** D145 — the account's notices, newest first. Opening the list marks nothing; each notice has its own "Marcar como lida". */
export function InboxList({ items, markRead, answer }: { items: readonly InboxItem[]; markRead: Action; answer?: Answer }) {
  return (
    <ul aria-label="Avisos" className="flex flex-col gap-3">
      {items.map((item) => (
        <Item key={item.id} item={item} markRead={markRead} answer={answer} />
      ))}
    </ul>
  );
}
