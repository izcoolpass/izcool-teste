import { Send, Smartphone } from "lucide-react";
import type { ClientTerms } from "@/shared/domain/client-terms";
import { Badge } from "@/shared/ui/badge";
import { Card, CardHeader } from "@/shared/ui/card";
import { EmptyState } from "@/shared/ui/feedback";
import { formatDate, formatTime } from "@/shared/ui/format";
import { audienceLabel } from "../domain/notification";
import type { SentNotice } from "../infrastructure/notification-queries";

/** D145 — what the school sent: date, title, audience and how many accounts received it (never the text). */
export function SentNotices({ notices, terms }: { notices: readonly SentNotice[]; terms: Pick<ClientTerms, "Students" | "Employees"> }) {
  return (
    <Card aria-labelledby="sent-notices-title">
      <CardHeader id="sent-notices-title" title="Avisos enviados" description="Os 50 mais recentes." />
      {notices.length === 0 ? (
        <EmptyState icon={<Send />} title="Nenhum aviso enviado" reason="Quando a coordenação enviar um aviso, ele aparece aqui com o público e o número de contas." />
      ) : (
        <ul className="divide-y divide-border">
          {notices.map((n) => (
            <li key={n.id} className="flex flex-col gap-1 py-3">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-display font-semibold">{n.title}</span>
                {n.withPush ? <Badge tone="info" icon={<Smartphone aria-hidden />}>Com push no celular</Badge> : null}
              </span>
              <span className="tabular text-label-sm text-muted-foreground">
                {formatDate(n.createdAt, n.timeZone)}, {formatTime(n.createdAt, n.timeZone)} · {audienceLabel(n.audience, terms)} · {n.recipients === 1 ? "1 conta" : `${n.recipients.toLocaleString("pt-BR")} contas`}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
